import { Response } from 'express';
import { Buffer } from 'buffer';

/**
 * Captures whatever a handler writes and hands the full body to `finalize`.
 * `flush` must be called exactly once by the finalize callback to actually
 * deliver bytes (with optional status override).
 */
export const interceptResponse = (
    res: Response,
    finalize: (
        body: Buffer,
        statusCode: number,
        flush: (body?: Buffer, statusCode?: number) => void
    ) => void
): void => {
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    const chunks: Buffer[] = [];
    let finished = false;

    const collect = (chunk: unknown, encoding?: unknown): void => {
        if (chunk === null || chunk === undefined) return;
        if (Buffer.isBuffer(chunk)) {
            chunks.push(chunk);
            return;
        }
        if (typeof chunk === 'string') {
            chunks.push(Buffer.from(chunk, typeof encoding === 'string' ? encoding as BufferEncoding : 'utf8'));
        }
    };

    const flush = (body?: Buffer, statusCode?: number): void => {
        if (typeof statusCode === 'number') res.statusCode = statusCode;
        if (typeof res.statusCode === 'number' && res.statusCode === 304) {
            res.removeHeader('Content-Type');
            res.removeHeader('Content-Length');
            originalEnd();
            return;
        }
        const payload = body ?? Buffer.concat(chunks);
        if (payload.length > 0) res.setHeader('Content-Length', String(payload.length));
        (originalWrite as unknown as (chunk: Buffer) => boolean)(payload);
        originalEnd();
    };

    res.write = ((chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
        collect(chunk, encoding);
        if (typeof encoding === 'function') (encoding as () => void)();
        else if (typeof callback === 'function') (callback as () => void)();
        return true;
    }) as Response['write'];

    res.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown): Response => {
        if (finished) return res;
        finished = true;
        collect(chunk, encoding);
        const body = Buffer.concat(chunks);
        finalize(body, res.statusCode, flush);
        if (typeof encoding === 'function') (encoding as () => void)();
        else if (typeof callback === 'function') (callback as () => void)();
        return res;
    }) as Response['end'];
};
