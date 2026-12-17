import { ClassConstructor, plainToInstance } from 'class-transformer';
import { ValidationError, validate } from 'class-validator';
import { RequestHandler } from 'express';
import { AppError } from './errors';

/**
 * Middleware that validates `req.body` against a DTO class. On success `req.body` becomes the
 * DTO instance; otherwise a 400 lists every problem. Unknown fields are rejected.
 */
export function validateBody(dtoClass: ClassConstructor<object>): RequestHandler {
  return async (req, _res, next) => {
    const body: unknown = req.body ?? {};
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new AppError(400, 'Request body must be a JSON object');
    }

    const dto = plainToInstance(dtoClass, body);
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length > 0) {
      throw new AppError(400, messages(errors).join(', '));
    }

    req.body = dto;
    next();
  };
}

/** Flattens class-validator's error tree; nested messages get their path, e.g. "parts.0: ...". */
function messages(errors: ValidationError[], path = ''): string[] {
  return errors.flatMap((error) => {
    const own = Object.values(error.constraints ?? {}).map((m) => (path ? `${path}: ${m}` : m));
    const childPath = path ? `${path}.${error.property}` : error.property;
    return [...own, ...messages(error.children ?? [], childPath)];
  });
}
