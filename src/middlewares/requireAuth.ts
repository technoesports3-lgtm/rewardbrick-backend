import { NextFunction, Request, Response } from 'express';
import pool from '../config/db';
import { sendApiError } from '../utils/apiResponse';
import { verifyAccessToken } from '../utils/tokens';

const SESSION_CACHE_TTL_MS = 10_000;
const SESSION_CACHE_MAX_ENTRIES = 10_000;
const LAST_SEEN_THROTTLE_MS = 60_000;

interface CachedSession {
    checkedAt: number;
    revoked: boolean;
    expired: boolean;
    inactiveUser: boolean;
    deviceId: string;
    accountDeviceId: string;
    userId: string;
}

const sessionCache = new Map<string, CachedSession>();
const lastSeenTouched = new Map<string, number>();

const PUBLIC_PATHS: RegExp[] = [
    /^\/users\/register\/?$/i,
    /^\/users\/login\/?$/i,
    /^\/users\/google-register\/?$/i,
    /^\/auth\/refresh\/?$/i,
    /^\/dashboard\/(notification-config|banners|affiliate-posts|redeem-cards|app-content)\/?$/i,
    /^\/tasks\/postback\/?$/i,
    /^\/tasks\/admob-ssv\/?$/i,
    /^\/health\/?$/i,
];

/** Health, credential endpoints and provider postbacks must stay unauthenticated. */
export const isPublicApiPath = (path: string): boolean =>
    PUBLIC_PATHS.some((pattern) => pattern.test(path));

const readSession = async (sessionId: string): Promise<CachedSession | null> => {
    const now = Date.now();
    const cached = sessionCache.get(sessionId);
    if (cached && now - cached.checkedAt < SESSION_CACHE_TTL_MS) {
        return cached;
    }

    const result = await pool.query(
        `SELECT s.revoked_at, s.expires_at, s.device_id, s.user_id,
                u.is_active, u.device_id AS account_device_id
         FROM user_sessions s
         LEFT JOIN users u ON u.user_id = s.user_id
         WHERE s.id = $1`,
        [sessionId]
    );
    const row = result.rows[0];
    if (!row) {
        return null;
    }

    const entry: CachedSession = {
        checkedAt: now,
        revoked: row.revoked_at !== null && row.revoked_at !== undefined,
        expired: new Date(row.expires_at).getTime() <= now,
        inactiveUser: row.is_active === false,
        deviceId: String(row.device_id ?? ''),
        accountDeviceId: String(row.account_device_id ?? ''),
        userId: String(row.user_id ?? ''),
    };

    if (sessionCache.size >= SESSION_CACHE_MAX_ENTRIES) {
        for (const [key, value] of sessionCache) {
            if (now - value.checkedAt > SESSION_CACHE_TTL_MS) sessionCache.delete(key);
        }
        if (sessionCache.size >= SESSION_CACHE_MAX_ENTRIES) sessionCache.clear();
    }
    sessionCache.set(sessionId, entry);
    return entry;
};

const touchLastSeen = (sessionId: string): void => {
    const now = Date.now();
    const last = lastSeenTouched.get(sessionId) ?? 0;
    if (now - last < LAST_SEEN_THROTTLE_MS) return;
    lastSeenTouched.set(sessionId, now);
    if (lastSeenTouched.size > SESSION_CACHE_MAX_ENTRIES) lastSeenTouched.clear();
    pool.query(
        'UPDATE user_sessions SET last_seen_at = NOW() WHERE id = $1',
        [sessionId]
    ).catch((error: Error) => {
        console.error('[AUTH] Could not refresh session last_seen_at:', error.message);
    });
};

const candidateUserIds = (req: Request): string[] => {
    const values: unknown[] = [];
    values.push(req.params?.userId);
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        values.push((req.body as Record<string, unknown>).userId);
        values.push((req.body as Record<string, unknown>).user_id);
    }
    values.push(req.query?.userId);
    return values
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter((value) => value.length > 0);
};

/**
 * Verifies the Bearer access token, binds req.auth, enforces the optional
 * X-Device-Id header and blocks IDOR attempts on userId parameters.
 */
export const requireAuth = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    if (isPublicApiPath(req.path)) {
        next();
        return;
    }

    const authorization = req.header('authorization') ?? '';
    const [scheme, token] = authorization.split(' ');
    if (!token || scheme.toLowerCase() !== 'bearer') {
        sendApiError(res, 401, 'INVALID_TOKEN', 'A Bearer access token is required.');
        return;
    }

    const verified = verifyAccessToken(token.trim());
    if (!verified.ok) {
        sendApiError(res, 401, verified.code, verified.message);
        return;
    }

    const claims = verified.claims;
    let session: CachedSession | null;
    try {
        session = await readSession(claims.sid);
    } catch (error) {
        console.error('[AUTH] Session lookup failed:', error);
        sendApiError(res, 503, 'SERVICE_UNAVAILABLE', 'Could not verify the session. Please retry.');
        return;
    }

    if (!session) {
        sendApiError(res, 401, 'INVALID_TOKEN', 'This session no longer exists.');
        return;
    }
    if (session.revoked) {
        sendApiError(res, 401, 'SESSION_REVOKED', 'This session has been revoked. Please sign in again.');
        return;
    }
    if (session.expired) {
        sendApiError(res, 401, 'TOKEN_EXPIRED', 'This session has expired. Please sign in again.');
        return;
    }
    if (session.userId !== claims.sub || session.deviceId !== claims.did) {
        sendApiError(res, 401, 'INVALID_TOKEN', 'Access token does not match its session.');
        return;
    }
    if (session.accountDeviceId !== session.deviceId) {
        sendApiError(res, 401, 'DEVICE_MISMATCH', 'This account is bound to a different device.');
        return;
    }
    if (session.inactiveUser) {
        sendApiError(res, 403, 'ACCOUNT_SUSPENDED', 'This account is currently suspended.');
        return;
    }

    const headerDeviceId = (req.header('x-device-id') ?? '').trim();
    if (headerDeviceId && headerDeviceId !== claims.did) {
        sendApiError(res, 401, 'DEVICE_MISMATCH', 'This token belongs to a different device.');
        return;
    }

    req.auth = {
        userId: claims.sub,
        deviceId: claims.did,
        sessionId: claims.sid,
    };
    touchLastSeen(claims.sid);

    for (const candidate of candidateUserIds(req)) {
        if (candidate !== req.auth.userId) {
            sendApiError(res, 403, 'FORBIDDEN_IDOR', 'You can only access your own account data.');
            return;
        }
    }

    next();
};

/** Clears the 10s session cache entry, e.g. right after logout/reset. */
export const invalidateSessionCache = (sessionId?: string): void => {
    if (sessionId) {
        sessionCache.delete(sessionId);
        return;
    }
    sessionCache.clear();
};
