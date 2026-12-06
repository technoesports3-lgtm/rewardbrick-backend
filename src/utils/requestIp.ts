import { Request } from 'express';

/** First hop of X-Forwarded-For when behind a proxy, then the socket address. */
export const getClientIp = (req: Request): string => {
    const forwarded = req.headers['x-forwarded-for'];
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const firstForwarded = typeof raw === 'string' ? raw.split(',')[0].trim() : '';
    const resolved = firstForwarded || req.ip || req.socket.remoteAddress || 'unknown';
    return String(resolved).slice(0, 64);
};

export const getUserAgent = (req: Request): string =>
    String(req.headers['user-agent'] ?? '').slice(0, 512);
