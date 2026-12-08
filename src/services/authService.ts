import { randomUUID } from 'crypto';
import { PoolClient } from 'pg';
import {
    ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS,
    generateRefreshToken,
    hashRefreshToken,
    refreshTokenExpiry,
    signAccessToken,
} from '../utils/tokens';

export const MAX_DEVICE_ID_LENGTH = 128;
const MAX_DEVICE_NAME_LENGTH = 120;
const MAX_PLATFORM_LENGTH = 32;

export interface DeviceInfo {
    deviceId: string;
    deviceName: string;
    deviceModel: string;
    platform: string;
}

export interface DeviceSecurityFlags {
    developer_options: boolean;
    usb_debugging: boolean;
    mock_location: boolean;
    emulator: boolean;
}

export interface AuthUserRow {
    user_id: string;
    email: string;
    full_name: string;
    wallet_balance?: unknown;
    referral_code?: string;
    created_at?: unknown;
    device_id?: string | null;
    is_active?: boolean;
}

export interface IssuedSession {
    sessionId: string;
    refreshToken: string;
    expiresAt: Date;
}

const asString = (value: unknown): string => typeof value === 'string' ? value : '';

const asBoolean = (value: unknown): boolean =>
    value === true || value === 'true' || value === 1 || value === '1';

export const normalizeEmail = (value: unknown): string =>
    asString(value).trim().toLowerCase().slice(0, 320);

export const parseDeviceInfo = (
    body: Record<string, unknown> | undefined
): { ok: true; device: DeviceInfo } | { ok: false; message: string } => {
    const rawDeviceId = body?.device_id ?? body?.deviceId;
    const deviceId = asString(rawDeviceId).trim();
    if (!deviceId) {
        return {
            ok: false,
            message: 'A stable device_id is required for every authentication request.',
        };
    }

    return {
        ok: true,
        device: {
            deviceId: deviceId.slice(0, MAX_DEVICE_ID_LENGTH),
            deviceName: asString(body?.device_name).trim().slice(0, MAX_DEVICE_NAME_LENGTH),
            deviceModel: asString(body?.device_model).trim().slice(0, MAX_DEVICE_NAME_LENGTH),
            platform: asString(body?.platform).trim().toLowerCase().slice(0, MAX_PLATFORM_LENGTH),
        },
    };
};

export const readDeviceSecurity = (value: unknown): DeviceSecurityFlags => {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
    return {
        developer_options: asBoolean(source.developer_options ?? source.developerOptions),
        usb_debugging: asBoolean(source.usb_debugging ?? source.usbDebugging),
        mock_location: asBoolean(source.mock_location ?? source.mockLocation),
        emulator: asBoolean(source.emulator),
    };
};

export const isSecurityBlocked = (flags: DeviceSecurityFlags): boolean =>
    flags.developer_options || flags.usb_debugging;

export const riskFlagsFor = (flags: DeviceSecurityFlags): string[] => {
    const flagsFound: string[] = [];
    if (flags.mock_location) flagsFound.push('mock_location');
    if (flags.emulator) flagsFound.push('emulator');
    return flagsFound;
};

export const toNumber = (value: unknown): number => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
};

/** Never expose password / internal security columns to clients. */
export const toPublicUser = (user: AuthUserRow | Record<string, unknown>) => ({
    user_id: String(user.user_id ?? ''),
    email: String(user.email ?? ''),
    full_name: String(user.full_name ?? ''),
    wallet_balance: toNumber(user.wallet_balance),
    referral_code: String(user.referral_code ?? ''),
    created_at: user.created_at ?? null,
});

export const revokeActiveSessions = async (
    client: PoolClient,
    userId: string,
    reason: string
): Promise<number> => {
    const result = await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW(), revoked_reason = $2
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId, reason]
    );
    return result.rowCount ?? 0;
};

export const createSession = async (
    client: PoolClient,
    params: {
        userId: string;
        device: DeviceInfo;
        ip: string;
        userAgent: string;
    }
): Promise<IssuedSession> => {
    const sessionId = randomUUID();
    const refreshToken = generateRefreshToken();
    const expiresAt = refreshTokenExpiry();

    await client.query(
        `INSERT INTO user_sessions
            (id, user_id, device_id, device_name, device_model, platform,
             refresh_token_hash, ip, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
            sessionId,
            params.userId,
            params.device.deviceId,
            params.device.deviceName,
            params.device.deviceModel,
            params.device.platform,
            hashRefreshToken(refreshToken),
            params.ip,
            params.userAgent,
            expiresAt,
        ]
    );

    return { sessionId, refreshToken, expiresAt };
};

/**
 * Binds the device on first successful auth. Returns `mismatch` when the
 * account already owns a different device; callers must not rebind.
 */
export const bindDevice = async (
    client: PoolClient,
    user: AuthUserRow,
    device: DeviceInfo
): Promise<{ ok: true; firstBind: boolean } | { ok: false }> => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `rewardbrick-device:${device.deviceId}`,
    ]);

    const deviceOwner = await client.query(
        `SELECT user_id
         FROM users
         WHERE device_id = $1
         ORDER BY device_bound_at ASC NULLS LAST, user_id ASC
         LIMIT 1`,
        [device.deviceId]
    );
    if (deviceOwner.rows[0] &&
        String(deviceOwner.rows[0].user_id) !== String(user.user_id)) {
        return { ok: false };
    }

    const existingDeviceId = user.device_id ? String(user.device_id).trim() : '';
    if (existingDeviceId && existingDeviceId !== device.deviceId) {
        return { ok: false };
    }

    if (!existingDeviceId) {
        await client.query(
            `UPDATE users
             SET device_id = $2,
                 device_name = $3,
                 device_platform = $4,
                 device_bound_at = NOW()
             WHERE user_id = $1`,
            [user.user_id, device.deviceId, device.deviceName, device.platform]
        );
        return { ok: true, firstBind: true };
    }

    return { ok: true, firstBind: false };
};

export const recordDeviceAttempt = async (
    client: PoolClient,
    params: {
        userId: string;
        deviceId: string;
        ip: string;
        userAgent: string;
        result: string;
    }
): Promise<void> => {
    await client.query(
        `INSERT INTO device_access_attempts (user_id, device_id, ip, user_agent, result)
         VALUES ($1, $2, $3, $4, $5)`,
        [params.userId, params.deviceId.slice(0, MAX_DEVICE_ID_LENGTH),
            params.ip, params.userAgent, params.result]
    );
};

export const recordSecurityEvent = async (
    client: PoolClient,
    params: {
        userId: string;
        eventType: string;
        details: Record<string, unknown>;
        ip: string;
        userAgent: string;
    }
): Promise<void> => {
    await client.query(
        `INSERT INTO security_events (user_id, event_type, details, ip, user_agent)
         VALUES ($1, $2, $3, $4, $5)`,
        [params.userId, params.eventType, JSON.stringify(params.details),
            params.ip, params.userAgent]
    );
};

export const buildAuthResponse = (params: {
    user: AuthUserRow | Record<string, unknown>;
    session: { sessionId: string; refreshToken: string };
    device: DeviceInfo;
    firstBind: boolean;
}) => ({
    status: 'success' as const,
    user: toPublicUser(params.user),
    tokens: {
        access_token: signAccessToken({
            userId: String(params.user.user_id),
            deviceId: params.device.deviceId,
            sessionId: params.session.sessionId,
        }),
        refresh_token: params.session.refreshToken,
        token_type: 'Bearer',
        access_expires_in: ACCESS_TOKEN_TTL_SECONDS(),
        refresh_expires_in: REFRESH_TOKEN_TTL_SECONDS(),
    },
    session: {
        session_id: params.session.sessionId,
        device_id: params.device.deviceId,
    },
    device: {
        bound: true,
        first_bind: params.firstBind,
    },
});

export const DEVICE_MISMATCH_MESSAGE =
    'This account or device is already linked to a different account or device. For security, only one account can be used on this device. Contact support if you need to reset the device binding.';

export const SECURITY_BLOCKED_MESSAGE =
    'Developer options or USB debugging detected. Disable them before signing in.';
