import { Response } from 'express';

/**
 * Sends the standard machine-readable error envelope used by the Flutter client.
 * Always include a `code` for auth / security failures.
 */
export const sendApiError = (
    res: Response,
    status: number,
    code: string,
    message: string
): Response => res.status(status).json({ status: 'error', code, message });

export const sendValidationError = (res: Response, message: string): Response =>
    sendApiError(res, 400, 'VALIDATION_ERROR', message);
