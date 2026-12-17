import { NextFunction, Request, Response } from 'express';

/** An expected failure: its message is shown to the client with this HTTP status. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Turns every error into `{ "status": "FAILED", "message": "..." }`.
 * Express only treats a middleware as an error handler if it has all four parameters.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ status: 'FAILED', message: err.message });
  } else if (isClientError(err)) {
    res.status(err.status).json({ status: 'FAILED', message: err.message });
  } else {
    console.error(err);
    res.status(500).json({ status: 'FAILED', message: 'Internal server error' });
  }
}

/**
 * Errors from express.json(), such as invalid JSON (400) or a body that is too large (413).
 * `expose: true` marks the message as safe to show the client.
 */
function isClientError(err: unknown): err is Error & { status: number } {
  return err instanceof Error && 'expose' in err && err.expose === true && 'status' in err;
}
