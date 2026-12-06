import { NextFunction, Request, Response } from 'express';
import { promisify } from 'util';
import { gzip } from 'zlib';
import { interceptResponse } from './responseBuffer';

const gzipAsync = promisify(gzip);
const MIN_COMPRESS_BYTES = 1024;

/**
 * Dependency-free gzip for JSON responses. Buffers the handler output, then
 * writes a single compressed payload. Skips HEAD/204/304/206, tiny bodies and
 * responses that are already encoded.
 */
export const gzipJsonResponses = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    if (req.method === 'HEAD') {
        next();
        return;
    }
    const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
    if (!/\bgzip\b/i.test(acceptEncoding)) {
        next();
        return;
    }

    interceptResponse(res, (body, statusCode, flush) => {
        const contentType = String(res.getHeader('content-type') ?? '');
        const alreadyEncoded = res.getHeader('content-encoding');
        const skip = statusCode < 200 ||
            [204, 206, 304].includes(statusCode) ||
            body.length <= MIN_COMPRESS_BYTES ||
            Boolean(alreadyEncoded) ||
            !/application\/json/i.test(contentType);

        if (skip) {
            flush(body, statusCode);
            return;
        }

        gzipAsync(body, { level: 6 })
            .then((compressed) => {
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Vary', 'Accept-Encoding');
                flush(compressed, statusCode);
            })
            .catch((error: Error) => {
                console.error('[PERF] gzip failed; sending uncompressed:', error.message);
                flush(body, statusCode);
            });
    });

    next();
};
