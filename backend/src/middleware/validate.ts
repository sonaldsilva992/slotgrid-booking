import { NextFunction, Request, Response } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { BadRequestError } from '../utils/errors';

type Source = 'body' | 'query' | 'params';

export function validate(schema: ZodSchema, source: Source = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(formatZodError(result.error));
      return;
    }
    if (source === 'query') {
      req.query = result.data as Request['query'];
    } else if (source === 'params') {
      req.params = result.data as Request['params'];
    } else {
      req.body = result.data;
    }
    next();
  };
}

function formatZodError(error: ZodError): BadRequestError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'root';
    fields[key] = fields[key] ?? [];
    fields[key].push(issue.message);
  }
  const firstMessage = error.issues[0]?.message ?? 'Validation failed';
  return new BadRequestError(firstMessage, { fields });
}
