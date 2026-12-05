import { Request, Response } from 'express';

import HttpStatusCodes from '@src/common/constants/HttpStatusCodes';
import { RouteError } from '@src/common/utils/route-errors';

/******************************************************************************
  Response helpers. Every JSON response has the shape
    { success: true, data }   or   { success: false, error }
******************************************************************************/

export function sendOk<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ success: true, data });
}

export function sendCreated<T>(res: Response, data: T): void {
  sendOk(res, data, HttpStatusCodes.CREATED);
}

export function badRequest(message: string): RouteError {
  return new RouteError(HttpStatusCodes.BAD_REQUEST, message);
}

export function notFound(what = 'Resource'): RouteError {
  return new RouteError(HttpStatusCodes.NOT_FOUND, `${what} not found`);
}

export function forbidden(message = 'You do not have access to this resource'): RouteError {
  return new RouteError(HttpStatusCodes.FORBIDDEN, message);
}

/******************************************************************************
                               Authenticated user
******************************************************************************/

export type Role = 'student' | 'volunteer' | 'admin';

export interface AuthUser {
  id: string;
  email?: string;
  role: Role;
}

/** The user set by requireAuth. Throws 401 when the route forgot the guard. */
export function currentUser(req: Request): AuthUser {
  const user = (req as Request & { user?: AuthUser }).user;
  if (!user) {
    throw new RouteError(HttpStatusCodes.UNAUTHORIZED, 'Authentication required');
  }
  return user;
}

/******************************************************************************
                                 Pagination
******************************************************************************/

export interface Page {
  page: number;
  limit: number;
  skip: number;
}

export interface Paged<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Read ?page and ?limit (bounded to 1..maxLimit, default 20). */
export function getPage(req: Request, defaultLimit = 20, maxLimit = 100): Page {
  const query = req.query as Record<string, unknown>;
  const rawPage = typeof query.page === 'string' ? parseInt(query.page, 10) : 1;
  const rawLimit =
    typeof query.limit === 'string' ? parseInt(query.limit, 10) : defaultLimit;
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Math.min(
    Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : defaultLimit, 1),
    maxLimit,
  );
  return { page, limit, skip: (page - 1) * limit };
}

export function paged<T>(items: T[], total: number, page: Page): Paged<T> {
  return {
    items,
    page: page.page,
    limit: page.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / page.limit)),
  };
}
