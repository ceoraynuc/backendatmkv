import { CookieOptions, Request, Response, Router } from 'express';

import Config from '@src/common/config';
import { ADMIN_COOKIE, verifyAccessToken } from '@src/common/middleware/authMiddleware';
import { authLimiter } from '@src/common/middleware/security';
import { badRequest, forbidden, sendOk } from '@src/common/utils/http';
import { optStr, reqEmail, reqStr } from '@src/common/utils/validate';
import { getSetting } from '@src/services/SettingsService';
import AuthService, {
  AuthResponse,
  REFRESH_TOKEN_TTL_MS,
  validatePasswordStrength,
} from '@src/services/AuthService';

/******************************************************************************
  /api/auth
  The access token is returned in the JSON body (keep it in memory on the
  client). The refresh token is only ever sent as an httpOnly cookie.
******************************************************************************/

export const REFRESH_COOKIE = 'mkv_refresh';

function cookieBase(): CookieOptions {
  return {
    httpOnly: true,
    secure: Config.isProduction,
    // Frontend (Vercel) and API (Hostinger) may be on different sites in
    // production, which requires SameSite=None + Secure.
    sameSite: Config.isProduction ? 'none' : 'lax',
    path: '/api/auth',
  };
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, { ...cookieBase(), maxAge: REFRESH_TOKEN_TTL_MS });
}

function clearAuthCookies(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, cookieBase());
  res.clearCookie(ADMIN_COOKIE, { path: '/' });
}

function readRefreshToken(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, string> | undefined;
  const fromCookie = cookies?.[REFRESH_COOKIE];
  if (fromCookie) return fromCookie;
  return optStr(req.body as Record<string, unknown>, 'refreshToken', { max: 2000 });
}

function respondWithSession(res: Response, result: AuthResponse, status = 200): void {
  setRefreshCookie(res, result.refreshToken);
  sendOk(res, { user: result.user, accessToken: result.accessToken }, status);
}

function checkPassword(password: string): void {
  const problem = validatePasswordStrength(password);
  if (problem) throw badRequest(problem);
}

/******************************************************************************
                                 Handlers
******************************************************************************/

/** POST /api/auth/register — students only. */
async function register(req: Request, res: Response) {
  const body = req.body as Record<string, unknown>;
  const name = reqStr(body, 'name', { max: 100, label: 'Name' });
  const email = reqEmail(body);
  const password = reqStr(body, 'password', { max: 200, label: 'Password' });
  const grade = optStr(body, 'grade', { max: 20, label: 'Grade' });
  checkPassword(password);

  if (!(await getSetting('registrationOpen', true))) {
    throw forbidden('Registration is closed right now');
  }

  const result = await AuthService.register(name, email, password, { grade });
  respondWithSession(res, result, 201);
}

/** POST /api/auth/login */
async function login(req: Request, res: Response) {
  const body = req.body as Record<string, unknown>;
  const email = reqEmail(body);
  const password = reqStr(body, 'password', { max: 200, label: 'Password' });

  const result = await AuthService.login(email, password);
  respondWithSession(res, result);
}

/** POST /api/auth/admin-login — legacy server-rendered admin pages. */
async function adminLogin(req: Request, res: Response) {
  const body = req.body as Record<string, unknown>;
  const email = reqEmail(body);
  const password = reqStr(body, 'password', { max: 200, label: 'Password' });

  const result = await AuthService.login(email, password);

  if (result.user.role !== 'admin') {
    throw forbidden('Admin access required');
  }

  res.cookie(ADMIN_COOKIE, result.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Config.isProduction,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });

  setRefreshCookie(res, result.refreshToken);
  sendOk(res, { message: 'Admin login successful', user: result.user });
}

/** POST /api/auth/refresh — rotates the refresh token. */
async function refresh(req: Request, res: Response) {
  const token = readRefreshToken(req);
  if (!token) {
    res.status(401).json({ success: false, error: 'Refresh token is required' });
    return;
  }

  try {
    const result = await AuthService.refresh(token);
    respondWithSession(res, result);
  } catch (err) {
    clearAuthCookies(res);
    throw err;
  }
}

/** POST /api/auth/logout — revokes refresh tokens and clears cookies. */
async function logout(req: Request, res: Response) {
  const authHeader = req.headers.authorization;
  const user = authHeader?.startsWith('Bearer ')
    ? verifyAccessToken(authHeader.substring(7))
    : null;

  if (user) {
    await AuthService.revokeTokens(user.id);
  } else {
    await AuthService.logoutWithRefreshToken(readRefreshToken(req));
  }

  clearAuthCookies(res);
  sendOk(res, { message: 'Logged out' });
}

/** POST /api/auth/forgot-password */
async function forgotPassword(req: Request, res: Response) {
  const body = req.body as Record<string, unknown>;
  const email = reqEmail(body);
  const adminPortal = body.portal === 'admin';

  await AuthService.forgotPassword(email, {
    adminPortal,
    origin: `${req.protocol}://${req.get('host') ?? ''}`,
  });

  // Same answer whether or not the email exists.
  sendOk(res, {
    message: 'If the email exists, a password reset link has been sent.',
  });
}

/** POST /api/auth/reset-password */
async function resetPassword(req: Request, res: Response) {
  const body = req.body as Record<string, unknown>;
  const token = reqStr(body, 'token', { max: 200, label: 'Token' });
  const newPassword = reqStr(body, 'newPassword', { max: 200, label: 'New password' });
  checkPassword(newPassword);

  await AuthService.resetPassword(token, newPassword);
  clearAuthCookies(res);
  sendOk(res, { message: 'Password reset successfully' });
}

/******************************************************************************
                                  Router
******************************************************************************/

const authRouter = Router();

authRouter.post('/register', authLimiter, register);
authRouter.post('/login', authLimiter, login);
authRouter.post('/admin-login', authLimiter, adminLogin);
authRouter.post('/refresh', refresh);
authRouter.post('/logout', logout);
authRouter.post('/forgot-password', authLimiter, forgotPassword);
authRouter.post('/reset-password', authLimiter, resetPassword);

export { setRefreshCookie };
export default authRouter;
