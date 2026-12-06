import { Request, Response } from 'express';
import { PoolClient } from 'pg';
import pool from '../config/db';
import {
    DEVICE_MISMATCH_MESSAGE,
    DeviceInfo,
    createSession,
    recordSecurityEvent,
    revokeActiveSessions,
} from '../services/authService';
import { invalidateSessionCache } from '../middlewares/requireAuth';
import { sendApiError } from '../utils/apiResponse';
import { getClientIp, getUserAgent } from '../utils/requestIp';
import {
    ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS,
    hashRefreshToken,
    isRefreshTokenFormat,
    signAccessToken,
} from '../utils/tokens';

const MAX_DEVICE_ID_LENGTH = 128;

const deviceFromSessionRow = (row: {
    device_id: unknown;
    device_name: unknown;
    device_model: unknown;
    platform: unknown;
}): DeviceInfo => ({
    deviceId: String(row.device_id ?? '').slice(0, MAX_DEVICE_ID_LENGTH),
    deviceName: String(row.device_name ?? ''),
    deviceModel: String(row.device_model ?? ''),
    platform: String(row.platform ?? ''),
});

export const AuthController = {
    refresh: async (req: Request, res: Response) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const rawDeviceId = typeof body.device_id === 'string' ? body.device_id.trim() : '';
        const deviceId = rawDeviceId.slice(0, MAX_DEVICE_ID_LENGTH);
        const refreshToken = body.refresh_token;

        if (!deviceId) {
            return sendApiError(res, 400, 'VALIDATION_ERROR', 'device_id is required to refresh a session.');
        }
        if (!isRefreshTokenFormat(refreshToken)) {
            return sendApiError(res, 401, 'INVALID_TOKEN', 'A valid refresh token is required.');
        }

        const tokenHash = hashRefreshToken(refreshToken);
        const client: PoolClient = await pool.connect();
        try {
            await client.query('BEGIN');
            const sessionResult = await client.query(
                `SELECT id, user_id, device_id, device_name, device_model, platform,
                        revoked_at, revoked_reason, expires_at
                 FROM user_sessions
                 WHERE refresh_token_hash = $1
                 FOR UPDATE`,
                [tokenHash]
            );
            const sessionRow = sessionResult.rows[0];
            if (!sessionRow) {
                await client.query('ROLLBACK');
                return sendApiError(res, 401, 'INVALID_TOKEN', 'Unknown refresh token.');
            }

            // A rotated/revoked token being replayed means the token family is
            // compromised: revoke every active session for the account.
            if (sessionRow.revoked_at) {
                if (sessionRow.revoked_reason === 'rotated') {
                    await revokeActiveSessions(client, sessionRow.user_id, 'refresh_token_reuse');
                    await recordSecurityEvent(client, {
                        userId: sessionRow.user_id,
                        eventType: 'refresh_token_reuse',
                        details: { session_id: sessionRow.id, device_id: deviceId },
                        ip: getClientIp(req),
                        userAgent: getUserAgent(req),
                    });
                    await client.query('COMMIT');
                    invalidateSessionCache();
                    return sendApiError(
                        res,
                        401,
                        'SESSION_REVOKED',
                        'This refresh token was already used. All sessions have been revoked for security.'
                    );
                }

                await client.query('ROLLBACK');
                return sendApiError(res, 401, 'SESSION_REVOKED', 'This session has been revoked.');
            }

            if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
                await client.query(
                    `UPDATE user_sessions
                     SET revoked_at = NOW(), revoked_reason = 'expired'
                     WHERE id = $1`,
                    [sessionRow.id]
                );
                await client.query('COMMIT');
                invalidateSessionCache(String(sessionRow.id));
                return sendApiError(res, 401, 'TOKEN_EXPIRED', 'Refresh token has expired. Please sign in again.');
            }

            if (String(sessionRow.device_id) !== deviceId) {
                await client.query('ROLLBACK');
                return sendApiError(res, 401, 'DEVICE_MISMATCH', 'This refresh token belongs to a different device.');
            }

            const userResult = await client.query(
                'SELECT * FROM users WHERE user_id = $1',
                [sessionRow.user_id]
            );
            const user = userResult.rows[0];
            if (!user) {
                await client.query('ROLLBACK');
                return sendApiError(res, 401, 'INVALID_TOKEN', 'Account for this session no longer exists.');
            }
            if (user.is_active === false) {
                await client.query('ROLLBACK');
                return sendApiError(res, 403, 'ACCOUNT_SUSPENDED', 'This account is currently suspended.');
            }
            if (user.device_id && String(user.device_id) !== deviceId) {
                await client.query('ROLLBACK');
                return sendApiError(res, 409, 'DEVICE_MISMATCH', DEVICE_MISMATCH_MESSAGE);
            }

            // Single-use rotation: retire the current row (keep its hash so
            // replay is detectable) and issue a brand-new session row.
            await client.query(
                `UPDATE user_sessions
                 SET revoked_at = NOW(), revoked_reason = 'rotated'
                 WHERE id = $1`,
                [sessionRow.id]
            );
            const device = deviceFromSessionRow(sessionRow);
            const issued = await createSession(client, {
                userId: String(sessionRow.user_id),
                device,
                ip: getClientIp(req),
                userAgent: getUserAgent(req),
            });

            await client.query('COMMIT');
            invalidateSessionCache();
            return res.status(200).json({
                status: 'success',
                tokens: {
                    access_token: signAccessToken({
                        userId: String(sessionRow.user_id),
                        deviceId: device.deviceId,
                        sessionId: issued.sessionId,
                    }),
                    refresh_token: issued.refreshToken,
                    token_type: 'Bearer',
                    access_expires_in: ACCESS_TOKEN_TTL_SECONDS(),
                    refresh_expires_in: REFRESH_TOKEN_TTL_SECONDS(),
                },
                session: {
                    session_id: issued.sessionId,
                    device_id: device.deviceId,
                },
                device: { bound: true, first_bind: false },
            });
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            console.error('[AUTH] Refresh failed:', error);
            return sendApiError(res, 500, 'SERVER_ERROR', 'Could not refresh the session.');
        } finally {
            client.release();
        }
    },

    logout: async (req: Request, res: Response) => {
        const auth = req.auth;
        if (!auth) {
            return sendApiError(res, 401, 'INVALID_TOKEN', 'Authentication required.');
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const refreshToken = body.refresh_token;

        try {
            await pool.query(
                `UPDATE user_sessions
                 SET revoked_at = NOW(), revoked_reason = 'logout'
                 WHERE id = $1 AND revoked_at IS NULL`,
                [auth.sessionId]
            );
            if (isRefreshTokenFormat(refreshToken)) {
                await pool.query(
                    `UPDATE user_sessions
                     SET revoked_at = NOW(), revoked_reason = 'logout'
                     WHERE refresh_token_hash = $1 AND user_id = $2 AND revoked_at IS NULL`,
                    [hashRefreshToken(refreshToken), auth.userId]
                );
            }
            invalidateSessionCache(auth.sessionId);
            return res.status(200).json({ status: 'success' });
        } catch (error) {
            console.error('[AUTH] Logout failed:', error);
            return sendApiError(res, 500, 'SERVER_ERROR', 'Could not revoke the session.');
        }
    },

    getSession: async (req: Request, res: Response) => {
        const auth = req.auth;
        if (!auth) {
            return sendApiError(res, 401, 'INVALID_TOKEN', 'Authentication required.');
        }
        try {
            const result = await pool.query(
                `SELECT s.id, s.device_id, s.device_name, s.created_at, s.last_seen_at,
                        s.ip, u.user_id, u.email, u.full_name
                 FROM user_sessions s
                 JOIN users u ON u.user_id = s.user_id
                 WHERE s.id = $1 AND s.revoked_at IS NULL`,
                [auth.sessionId]
            );
            const row = result.rows[0];
            if (!row) {
                invalidateSessionCache(auth.sessionId);
                return sendApiError(res, 401, 'SESSION_REVOKED', 'This session has been revoked.');
            }
            return res.status(200).json({
                status: 'success',
                session: {
                    session_id: row.id,
                    device_id: row.device_id,
                    device_name: row.device_name,
                    created_at: row.created_at,
                    last_seen_at: row.last_seen_at,
                    ip: row.ip,
                },
                user: {
                    user_id: row.user_id,
                    email: row.email,
                    full_name: row.full_name,
                },
            });
        } catch (error) {
            console.error('[AUTH] Session lookup failed:', error);
            return sendApiError(res, 500, 'SERVER_ERROR', 'Could not load the session.');
        }
    },

    requestDeviceReset: async (req: Request, res: Response) => {
        const auth = req.auth;
        if (!auth) {
            return sendApiError(res, 401, 'INVALID_TOKEN', 'Authentication required.');
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const note = typeof body.note === 'string'
            ? body.note.trim().slice(0, 500)
            : typeof body.reason === 'string'
                ? body.reason.trim().slice(0, 500)
                : '';

        try {
            await pool.query(
                `INSERT INTO device_reset_requests (user_id, device_id, note)
                 VALUES ($1, $2, $3)`,
                [auth.userId, auth.deviceId, note]
            );
            return res.status(200).json({
                status: 'success',
                message: 'Device reset request received. Support will review it and reset the device binding.',
            });
        } catch (error) {
            console.error('[AUTH] Device reset request failed:', error);
            return sendApiError(res, 500, 'SERVER_ERROR', 'Could not record the device reset request.');
        }
    },
};
