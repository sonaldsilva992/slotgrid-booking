import { NextFunction, Request, Response } from 'express';
import { isCheckConstraintError, isDuplicateEntryError, isForeignKeyError } from '../config/database';
import { AppError } from '../utils/errors';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (isDuplicateEntryError(err)) {
    res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'A conflicting record already exists',
      },
    });
    return;
  }

  if (isCheckConstraintError(err)) {
    res.status(400).json({
      error: {
        code: 'CONSTRAINT_VIOLATION',
        message: 'Request violates a data integrity constraint',
      },
    });
    return;
  }

  if (isForeignKeyError(err)) {
    res.status(409).json({
      error: {
        code: 'REFERENCE_ERROR',
        message: 'Referenced record does not exist or cannot be removed while in use',
      },
    });
    return;
  }

  console.error('[Unhandled Error]', err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred',
    },
  });
}
