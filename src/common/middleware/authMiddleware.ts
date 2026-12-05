import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

import Config from '@src/common/config';
import { AuthUser, Role } from '@src/common/utils/http';

type JwtPayload = {
  sub: string;
  email?: string;
  role?: Role;
  type?: 'access' | 'refresh';
};

export const ADMIN_COOKIE = 'admin_access_token';

function getToken(req: Request): string | null {
  const authHeader = req.headers.authorization;

  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  const cookies = req.cookies as Record<string, string> | undefined;
  return cookies?.[ADMIN_COOKIE] ?? null;
}

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ success: false, error });
}

/** Verify an access token and return the user, or null when invalid. */
export function verifyAccessToken(token: string): AuthUser | null {
  const secret = Config.jwtSecret;
  if (!secret) return null;
  try {
    const decoded = jwt.verify(token, secret) as JwtPayload;
    if (decoded.type !== 'access' || !decoded.sub || !decoded.role) {
      return null;
    }
    return { id: decoded.sub, email: decoded.email, role: decoded.role };
  } catch {
    return null;
  }
}

/**
 * Require a valid access token (Authorization: Bearer <token>, or the admin
 * cookie used by the legacy admin pages). Sets req.user.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!Config.jwtSecret) {
    fail(res, 500, 'JWT secret is not configured');
    return;
  }

  const token = getToken(req);
  if (!token) {
    fail(res, 401, 'Authentication required');
    return;
  }

  const user = verifyAccessToken(token);
  if (!user) {
    fail(res, 401, 'Invalid or expired token');
    return;
  }

  (req as Request & { user?: AuthUser }).user = user;
  next();
}

/**
 * Require one of the given roles. Includes requireAuth, so it can be used on
 * its own: router.get('/x', requireRole('admin'), handler).
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      const user = (req as Request & { user?: AuthUser }).user;
      if (!user || !roles.includes(user.role)) {
        fail(res, 403, 'You do not have permission to do this');
        return;
      }
      next();
    });
  };
}

/** Kept for existing routes: same as requireRole('admin'). */
export const requireAdmin = requireRole('admin');

/** Guard for the legacy server-rendered admin pages: redirects to login. */
export function requireAdminPage(req: Request, res: Response, next: NextFunction): void {
  const cookies = req.cookies as Record<string, string> | undefined;
  const token = cookies?.[ADMIN_COOKIE];
  const user = token ? verifyAccessToken(token) : null;

  if (!user || user.role !== 'admin') {
    res.clearCookie(ADMIN_COOKIE);
    res.redirect('/admin/login');
    return;
  }

  next();
}
