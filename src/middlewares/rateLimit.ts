import { NextFunction, Request, Response } from 'express';
import { getClientIp } from '../utils/requestIp';
import { sendApiError } from '../utils/apiResponse';

interface RateLimitOptions {
    bucket: string;
    limit: number;
    windowMs: number;
}

interface BucketState {
    hits: number[];
    lastSeen: number;
}

const buckets = new Map<string, BucketState>();
const MAX_BUCKETS = 20_000;
let lastSweep = Date.now();

/** Drops stale buckets so memory stays bounded even under IP scanning. */
const sweep = (now: number, windowMs: number): void => {
    if (now - lastSweep < 60_000 && buckets.size < MAX_BUCKETS) return;
    lastSweep = now;
    const oldestAllowed = now - Math.max(windowMs, 10 * 60 * 1000);
    for (const [key, state] of buckets) {
        if (state.lastSeen < oldestAllowed) buckets.delete(key);
    }
    if (buckets.size >= MAX_BUCKETS) {
        buckets.clear();
    }
};

export const rateLimit = (options: RateLimitOptions) => {
    const { bucket, limit, windowMs } = options;

    return (req: Request, res: Response, next: NextFunction): void => {
        const now = Date.now();
        sweep(now, windowMs);

        const ip = getClientIp(req);
        const key = `${bucket}:${ip}`;
        let state = buckets.get(key);
        if (!state) {
            state = { hits: [], lastSeen: now };
            buckets.set(key, state);
        }
        state.lastSeen = now;
        state.hits = state.hits.filter((timestamp) => now - timestamp < windowMs);

        if (state.hits.length >= limit) {
            const oldestHit = state.hits[0] ?? now;
            const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldestHit)) / 1000));
            res.setHeader('Retry-After', String(retryAfterSeconds));
            sendApiError(
                res,
                429,
                'RATE_LIMITED',
                `Too many requests. Please try again in ${retryAfterSeconds} second(s).`
            );
            return;
        }

        state.hits.push(now);
        next();
    };
};
