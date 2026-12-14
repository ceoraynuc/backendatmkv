import { NextFunction, Request, Response } from 'express';
import logger from 'jet-logger';

import Config from '@src/common/config';
import HttpStatusCodes from '@src/common/constants/HttpStatusCodes';
import { RouteError } from '@src/common/utils/route-errors';

/**
 * One JSON error format for the whole API: { success: false, error }.
 * Stack traces are never sent to the client; in production unknown errors
 * get a generic message.
 */
export function errorHandler(
  err: Error & { status?: number; code?: number; type?: string; name?: string },
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  let status: number = HttpStatusCodes.INTERNAL_SERVER_ERROR;
  let message = 'Something went wrong';

  if (err instanceof RouteError) {
    status = err.status;
    message = err.message;
  } else if (err.type === 'entity.parse.failed') {
    status = HttpStatusCodes.BAD_REQUEST;
    message = 'Request body is not valid JSON';
  } else if (err.type === 'entity.too.large') {
    status = HttpStatusCodes.PAYLOAD_TOO_LARGE;
    message = 'Request body is too large';
  } else if (err.name === 'CastError') {
    status = HttpStatusCodes.BAD_REQUEST;
    message = 'Invalid id';
  } else if (err.name === 'ValidationError') {
    status = HttpStatusCodes.BAD_REQUEST;
    message = err.message;
  } else if (err.code === 11000) {
    status = HttpStatusCodes.CONFLICT;
    message = 'A record with these details already exists';
  } else if (!Config.isProduction) {
    message = err.message;
  }

  if (status >= 500 && !Config.isTest) {
    logger.err(err, true);
  }

  res.status(status).json({ success: false, error: message });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(HttpStatusCodes.NOT_FOUND).json({ success: false, error: 'Not found' });
}
