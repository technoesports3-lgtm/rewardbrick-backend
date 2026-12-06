import { Request, Response } from 'express';
import pool from '../config/db';
import { invalidateSessionCache } from '../middlewares/requireAuth';
import { sendApiError } from '../utils/apiResponse';
import { getClientIp, getUserAgent } from '../utils/requestIp';

const readFlags = (value: unknown): Record<string, boolean> => {
    const source = value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
    const flags: Record<string, boolean> = {};
    let count = 0;
    for (const [key, raw] of Object.entries(source)) {
        if (count >= 20) break;
        if (!/^[a-z0-9_]{1,64}$/i.test(key)) continue;
        flags[key] = raw === true || raw === 'true' || raw === 1 || raw === '1';
        count += 1;
    }
    return flags;
};

export const SecurityController = {
    getStatus: async (req: Request, res: Response) => {
        const auth = req.auth;
        if (!auth) {
            return sendApiError(res, 401, 'INVALID_TOKEN', 'Authentication required.');
        }

        try {
            const [sessionResult, userResult, activeResult] = await Promise.all([
                pool.query(
                    `SELECT device_id, device_name, created_at, last_seen_at
                     FROM user_sessions WHERE id = $1`,
                    [auth.sessionId]
                ),
                pool.query(
                    'SELECT device_id, device_name FROM users WHERE user_id = $1',
                    [auth.userId]
                ),
                pool.query(
                    `SELECT COUNT(*) AS active_sessions
                     FROM user_sessions
                     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
                    [auth.userId]
                ),
            ]);

            const session = sessionResult.rows[0];
            if (!session) {
                invalidateSessionCache(auth.sessionId);
                return sendApiError(res, 401, 'SESSION_REVOKED', 'This session has been revoked.');
            }
            const user = userResult.rows[0] ?? {};

            return res.status(200).json({
                status: 'success',
                device_locked: Boolean(user.device_id),
                device_id: user.device_id ?? session.device_id ?? auth.deviceId,
                device_name: session.device_name ?? user.device_name ?? '',
                last_login_at: session.created_at ?? null,
                active_sessions: Number(activeResult.rows[0]?.active_sessions ?? 0),
                risk_flags: [],
            });
        } catch (error) {
            console.error('[SECURITY] Status lookup failed:', error);
            return sendApiError(res, 500, 'SERVER_ERROR', 'Could not load security status.');
        }
    },

    report: async (req: Request, res: Response) => {
        const auth = req.auth;
        if (!auth) {
            return sendApiError(res, 401, 'INVALID_TOKEN', 'Authentication required.');
        }

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const flags = readFlags(body.flags);
        const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

        try {
            await pool.query(
                `INSERT INTO security_events (user_id, event_type, details, ip, user_agent)
                 VALUES ($1, $2, $3, $4, $5)`,
                [
                    auth.userId,
                    'client_report',
                    JSON.stringify({ flags, reason }),
                    getClientIp(req),
                    getUserAgent(req),
                ]
            );
        } catch (error) {
            // Reporting is best-effort: never fail the client for a bad body.
            console.error('[SECURITY] Could not store client report:', error);
        }

        return res.status(200).json({ status: 'success' });
    },
};
