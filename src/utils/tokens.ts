import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

const ISSUER = 'rewardbrick';
const DEFAULT_ACCESS_TTL = 900;
const DEFAULT_REFRESH_TTL = 2592000;

const readTtl = (name: string, fallback: number, min: number, max: number): number => {
    const parsed = Number(process.env[name]);
    if (!Number.isFinite(parsed)) return fallback;
    const rounded = Math.floor(parsed);
    if (rounded < min) return min;
    if (rounded > max) return max;
    return rounded;
};

export const ACCESS_TOKEN_TTL_SECONDS = (): number =>
    readTtl('AUTH_ACCESS_TTL', DEFAULT_ACCESS_TTL, 60, 86400);

export const REFRESH_TOKEN_TTL_SECONDS = (): number =>
    readTtl('AUTH_REFRESH_TTL', DEFAULT_REFRESH_TTL, 3600, 7776000);

export interface AccessTokenClaims {
    sub: string;
    did: string;
    sid: string;
    jti: string;
    iat: number;
    exp: number;
    iss: string;
}

export type VerifyResult =
    | { ok: true; claims: AccessTokenClaims }
    | { ok: false; code: 'INVALID_TOKEN' | 'TOKEN_EXPIRED'; message: string };

let cachedSecret: string | null = null;
let warnedAboutFallback = false;

const resolveSecret = (): string => {
    if (cachedSecret) return cachedSecret;
    const configured = (process.env.AUTH_JWT_SECRET ?? '').trim();
    if (configured.length >= 32) {
        cachedSecret = configured;
        return cachedSecret;
    }

    if (configured) {
        throw new Error('AUTH_JWT_SECRET must be at least 32 characters long.');
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('AUTH_JWT_SECRET must be configured in production.');
    }

    cachedSecret = randomBytes(32).toString('hex');
    if (!warnedAboutFallback) {
        warnedAboutFallback = true;
        console.warn('[AUTH] AUTH_JWT_SECRET is unset; using an ephemeral development-only secret.');
    }
    return cachedSecret;
};

export const assertAuthConfiguration = (): void => {
    resolveSecret();
};

const base64url = (value: Buffer | string): string => Buffer.from(value).toString('base64url');

const sign = (headerPart: string, payloadPart: string): string =>
    createHmac('sha256', resolveSecret())
        .update(`${headerPart}.${payloadPart}`)
        .digest('base64url');

const parseJsonSegment = (segment: string): Record<string, unknown> | null => {
    try {
        const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed as Record<string, unknown>
            : null;
    } catch {
        return null;
    }
};

export const signAccessToken = (input: {
    userId: string;
    deviceId: string;
    sessionId: string;
}): string => {
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64url(JSON.stringify({
        sub: input.userId,
        did: input.deviceId,
        sid: input.sessionId,
        jti: randomBytes(16).toString('hex'),
        iat: now,
        exp: now + ACCESS_TOKEN_TTL_SECONDS(),
        iss: ISSUER,
    } satisfies AccessTokenClaims));
    return `${header}.${payload}.${sign(header, payload)}`;
};

export const verifyAccessToken = (token: string): VerifyResult => {
    const parts = token.split('.');
    if (parts.length !== 3) {
        return { ok: false, code: 'INVALID_TOKEN', message: 'Malformed access token.' };
    }

    const [headerPart, payloadPart, signaturePart] = parts;
    const header = parseJsonSegment(headerPart);
    if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
        return { ok: false, code: 'INVALID_TOKEN', message: 'Unsupported access token.' };
    }

    let suppliedSignature: Buffer;
    try {
        suppliedSignature = Buffer.from(signaturePart, 'base64url');
    } catch {
        return { ok: false, code: 'INVALID_TOKEN', message: 'Malformed access token signature.' };
    }

    const expectedSignature = Buffer.from(sign(headerPart, payloadPart), 'base64url');
    if (suppliedSignature.length !== expectedSignature.length ||
        !timingSafeEqual(suppliedSignature, expectedSignature)) {
        return { ok: false, code: 'INVALID_TOKEN', message: 'Invalid access token signature.' };
    }

    const payload = parseJsonSegment(payloadPart);
    if (!payload ||
        typeof payload.sub !== 'string' || !payload.sub ||
        typeof payload.did !== 'string' || !payload.did ||
        typeof payload.sid !== 'string' || !payload.sid ||
        typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) ||
        typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) ||
        payload.iss !== ISSUER) {
        return { ok: false, code: 'INVALID_TOKEN', message: 'Invalid access token claims.' };
    }

    if (payload.exp <= Math.floor(Date.now() / 1000)) {
        return { ok: false, code: 'TOKEN_EXPIRED', message: 'Access token has expired.' };
    }

    return {
        ok: true,
        claims: {
            sub: payload.sub,
            did: payload.did,
            sid: payload.sid,
            jti: typeof payload.jti === 'string' ? payload.jti : '',
            iat: payload.iat,
            exp: payload.exp,
            iss: ISSUER,
        },
    };
};

export const generateRefreshToken = (): string => randomBytes(32).toString('hex');

export const hashRefreshToken = (token: string): string =>
    createHash('sha256').update(token).digest('hex');

export const isRefreshTokenFormat = (token: unknown): token is string =>
    typeof token === 'string' && /^[a-f0-9]{64}$/i.test(token);

export const refreshTokenExpiry = (): Date =>
    new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS() * 1000);
