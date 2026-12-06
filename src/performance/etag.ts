import { NextFunction, Request, Response } from 'express';
import { createHash } from 'crypto';
import { interceptResponse } from './responseBuffer';

const DASHBOARD_CACHE_CONTROL = 'private, max-age=15';

const matchesIfNoneMatch = (header: string | string[] | undefined, etag: string): boolean => {
    const raw = Array.isArray(header) ? header.join(',') : header ?? '';
    return raw.split(',').some((value) => {
        const candidate = value.trim();
        return candidate === '*' || candidate === etag;
    });
};

/**
 * Weak ETag + private 15s caching for GET /api/v1/dashboard/* responses.
 * Mounted on the dashboard router so other endpoints keep their own headers.
 */
export const dashboardEtag = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    if (req.method !== 'GET') {
        next();
        return;
    }

    interceptResponse(res, (body, statusCode, flush) => {
        if (statusCode !== 200 && statusCode !== 304) {
            flush(body, statusCode);
            return;
        }

        res.setHeader('Cache-Control', DASHBOARD_CACHE_CONTROL);

        if (statusCode === 304) {
            flush(body, 304);
            return;
        }

        const etag = `W/"${createHash('sha1').update(body).digest('base64url')}"`;
        res.setHeader('ETag', etag);

        if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
            flush(Buffer.alloc(0), 304);
            return;
        }

        flush(body, statusCode);
    });

    next();
};
