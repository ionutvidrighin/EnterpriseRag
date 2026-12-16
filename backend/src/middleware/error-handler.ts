import type { NextFunction, Request, Response } from 'express';
import type { ErrorResponse } from '@enterprise-rag/shared';
import { HttpError } from './http-error';

const clientStatus = (err: unknown): number | undefined => {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown };
  const value = typeof status === 'number' ? status : statusCode;
  return typeof value === 'number' && value >= 400 && value < 500 ? value : undefined;
};

// Maps errors to the Architecture error format. Intentionally does not log (no logger yet).
export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response<ErrorResponse>,
  _next: NextFunction,
): void => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details === undefined ? {} : { details: err.details }),
      },
    });
    return;
  }
  const status = clientStatus(err);
  if (status !== undefined) {
    const parseFailed = (err as { type?: unknown }).type === 'entity.parse.failed';
    res.status(status).json({
      error: {
        code: 'INVALID_REQUEST',
        message: parseFailed ? 'Malformed JSON body' : 'Invalid request',
      },
    });
    return;
  }
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
