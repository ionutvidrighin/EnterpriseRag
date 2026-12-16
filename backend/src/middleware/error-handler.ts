import type { NextFunction, Request, Response } from 'express';
import type { ErrorResponse } from '@enterprise-rag/shared';

// Placeholder: returns the Architecture error format. No logging or auth behavior yet.
export const errorHandler = (
  _err: unknown,
  _req: Request,
  res: Response<ErrorResponse>,
  _next: NextFunction,
): void => {
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
