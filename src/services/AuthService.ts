import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

import Config from '@src/common/config';
import HttpStatusCodes from '@src/common/constants/HttpStatusCodes';
import { RouteError } from '@src/common/utils/route-errors';
import UserModel, { IUserDocument, UserRole } from '@src/models/User.model';
import UserRepo from '@src/repos/UserRepo';
import { sendResetEmail } from '@src/services/EmailService';

/******************************************************************************
                                Constants
******************************************************************************/

const Errors = {
  INVALID_CREDENTIALS: 'Invalid email or password',
  EMAIL_EXISTS: 'Email already registered',
  INVALID_REFRESH_TOKEN: 'Invalid refresh token',
  MISSING_JWT_SECRET: 'JWT secret is not configured',
  INVALID_RESET_TOKEN: 'Invalid or expired reset token',
  BLOCKED: 'User account is blocked',
  WRONG_PASSWORD: 'Current password is incorrect',
} as const;

export const BCRYPT_ROUNDS = 10;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // bcrypt only uses the first 72 bytes
export const ACCESS_TOKEN_EXPIRES_IN = '15m';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

function getJwtSecret(): string {
  const secret = Config.jwtSecret;
  if (!secret) {
    throw new RouteError(HttpStatusCodes.INTERNAL_SERVER_ERROR, Errors.MISSING_JWT_SECRET);
  }
  return secret;
}

/******************************************************************************
                              Types
******************************************************************************/

export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
}

export interface AuthResponse {
  user: AuthUserDto;
  accessToken: string;
  refreshToken: string;
}

/******************************************************************************
                              Helpers
******************************************************************************/

function toDto(user: IUserDocument): AuthUserDto {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    avatarUrl: user.avatarUrl,
  };
}

function createAccessToken(user: IUserDocument): string {
  return jwt.sign(
    { sub: String(user._id), email: user.email, role: user.role, type: 'access' },
    getJwtSecret(),
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN },
  );
}

function createRefreshToken(user: IUserDocument): string {
  return jwt.sign(
    { sub: String(user._id), type: 'refresh', ver: user.tokenVersion ?? 0 },
    getJwtSecret(),
    { expiresIn: Math.floor(REFRESH_TOKEN_TTL_MS / 1000) },
  );
}

function createAuthResponse(user: IUserDocument): AuthResponse {
  return {
    user: toDto(user),
    accessToken: createAccessToken(user),
    refreshToken: createRefreshToken(user),
  };
}

let dummyHash: string | null = null;
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS) as string;
  return dummyHash;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`;
  if (Buffer.byteLength(password) > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters`;
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number';
  }
  return null;
}

/******************************************************************************
                              Register / Login
******************************************************************************/

/**
 * Public sign-up creates students only. Volunteer and admin accounts are
 * created by an admin (see AdminService).
 */
async function register(
  name: string,
  email: string,
  password: string,
  extra: { grade?: string } = {},
): Promise<AuthResponse> {
  if (await UserRepo.existsByEmail(email)) {
    throw new RouteError(HttpStatusCodes.CONFLICT, Errors.EMAIL_EXISTS);
  }

  const user = await UserModel.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
    role: 'student',
    status: 'active',
    grade: extra.grade,
    created: new Date(),
  });

  return createAuthResponse(user);
}

async function login(email: string, password: string): Promise<AuthResponse> {
  const user = await UserRepo.getByEmail(email);

  // Always run bcrypt so response time does not reveal whether the email exists.
  const hash = user?.passwordHash ?? getDummyHash();
  const passwordMatches = await bcrypt.compare(password, hash);

  if (!user || !passwordMatches) {
    throw new RouteError(HttpStatusCodes.UNAUTHORIZED, Errors.INVALID_CREDENTIALS);
  }

  if (user.status === 'blocked') {
    throw new RouteError(HttpStatusCodes.FORBIDDEN, Errors.BLOCKED);
  }

  user.lastActiveAt = new Date();
  await user.save();

  return createAuthResponse(user);
}

/******************************************************************************
                         Refresh / Logout (revocation)
******************************************************************************/

/**
 * Exchange a refresh token for a new access token and a rotated refresh
 * token. Tokens issued before the last logout or password change are
 * rejected because their `ver` no longer matches user.tokenVersion.
 */
async function refresh(refreshToken: string): Promise<AuthResponse> {
  let payload: jwt.JwtPayload & { type?: string; ver?: number };
  try {
    payload = jwt.verify(refreshToken, getJwtSecret()) as typeof payload;
  } catch {
    throw new RouteError(HttpStatusCodes.UNAUTHORIZED, Errors.INVALID_REFRESH_TOKEN);
  }

  if (payload.type !== 'refresh' || !payload.sub) {
    throw new RouteError(HttpStatusCodes.UNAUTHORIZED, Errors.INVALID_REFRESH_TOKEN);
  }

  const user = await UserModel.findById(payload.sub);

  if (!user || (payload.ver ?? 0) !== (user.tokenVersion ?? 0)) {
    throw new RouteError(HttpStatusCodes.UNAUTHORIZED, Errors.INVALID_REFRESH_TOKEN);
  }

  if (user.status === 'blocked') {
    throw new RouteError(HttpStatusCodes.FORBIDDEN, Errors.BLOCKED);
  }

  return createAuthResponse(user);
}

/** Revoke every refresh token of the user (logout from all devices). */
async function revokeTokens(userId: string): Promise<void> {
  await UserModel.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

/** Logout using a refresh token (cookie). Invalid tokens are ignored. */
async function logoutWithRefreshToken(refreshToken: string | undefined): Promise<void> {
  if (!refreshToken) return;
  try {
    const payload = jwt.verify(refreshToken, getJwtSecret()) as jwt.JwtPayload & { type?: string };
    if (payload.type === 'refresh' && payload.sub) {
      await revokeTokens(payload.sub);
    }
  } catch {
    // Already invalid: nothing to revoke.
  }
}

/******************************************************************************
                          Forgot / Reset / Change
******************************************************************************/

/**
 * Email a single-use reset link valid for 15 minutes. Never reveals whether
 * the email exists. `adminPortal` sends the link to the legacy admin page.
 */
async function forgotPassword(email: string, opts: { adminPortal?: boolean; origin?: string } = {}): Promise<void> {
  const user = await UserRepo.getByEmail(email);
  if (!user) return;

  const resetToken = crypto.randomBytes(32).toString('hex');
  user.resetTokenHash = hashToken(resetToken);
  user.resetTokenExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  await user.save();

  const base = opts.adminPortal && opts.origin ? `${opts.origin}/admin` : Config.frontendUrl;
  const resetLink = `${base}/reset-password?token=${encodeURIComponent(resetToken)}`;

  await sendResetEmail(user.email, resetLink);
}

async function resetPassword(token: string, newPassword: string): Promise<void> {
  const user = await UserModel.findOne({
    resetTokenHash: hashToken(token),
    resetTokenExpiresAt: { $gt: new Date() },
  });

  if (!user) {
    throw new RouteError(HttpStatusCodes.BAD_REQUEST, Errors.INVALID_RESET_TOKEN);
  }

  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  // Single use: clear the token. Also sign out every existing session.
  user.resetTokenHash = undefined;
  user.resetTokenExpiresAt = undefined;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();
}

async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<AuthResponse> {
  const user = await UserModel.findById(userId);
  if (!user) throw new RouteError(HttpStatusCodes.NOT_FOUND, 'User not found');

  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new RouteError(HttpStatusCodes.BAD_REQUEST, Errors.WRONG_PASSWORD);
  }

  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();

  // New tokens for this device; other devices are signed out.
  return createAuthResponse(user);
}

/******************************************************************************
                                Export
******************************************************************************/

export default {
  Errors,
  register,
  login,
  refresh,
  revokeTokens,
  logoutWithRefreshToken,
  forgotPassword,
  resetPassword,
  changePassword,
} as const;
