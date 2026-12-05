import { NextFunction, Request, Response } from 'express';

import Config from '@src/common/config';

/******************************************************************************
                                    CORS
  Only origins listed in FRONTEND_URL (comma-separated) may call the API from
  a browser. Credentials are allowed so the refresh-token cookie works.
******************************************************************************/

export function cors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;

  if (origin) {
    const allowed = Config.frontendUrls.includes(origin.replace(/\/$/, ''));

    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS') {
      res.status(allowed ? 204 : 403).end();
      return;
    }
  }

  next();
}

/******************************************************************************
                         NoSQL-injection sanitization
  Removes keys that start with "$" or contain "." from JSON bodies so that
  operator objects like { "$gt": "" } never reach Mongoose.
******************************************************************************/

function clean(value: unknown, depth = 0): unknown {
  if (depth > 20) return undefined;
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.') || key === '__proto__') continue;
      out[key] = clean(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeBody(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = clean(req.body);
  }
  next();
}

/******************************************************************************
                              Rate limiting
  Simple fixed-window, in-memory limiter keyed by IP. Good enough for one PM2
  process; use a shared store (Redis) if the API is scaled out.
******************************************************************************/

interface Bucket {
  count: number;
  resetAt: number;
}

export function rateLimit(opts: { windowMs: number; max: number; name: string }) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (Config.isTest) {
      next();
      return;
    }

    const now = Date.now();
    const key = `${opts.name}:${req.ip ?? 'unknown'}`;
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    res.setHeader('RateLimit-Limit', String(opts.max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.max - bucket.count)));

    if (bucket.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({
        success: false,
        error: 'Too many requests. Please try again later.',
      });
      return;
    }

    // Occasionally drop expired buckets so memory stays bounded.
    if (buckets.size > 10000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }

    next();
  };
}

export const authLimiter = rateLimit({ name: 'auth', windowMs: 15 * 60 * 1000, max: 20 });
export const uploadLimiter = rateLimit({ name: 'upload', windowMs: 60 * 60 * 1000, max: 30 });

/******************************************************************************
                       HTTPS redirect (production only)
******************************************************************************/

export function httpsOnly(req: Request, res: Response, next: NextFunction): void {
  if (Config.isProduction && !req.secure) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      res.redirect(301, `https://${req.headers.host ?? ''}${req.originalUrl}`);
      return;
    }
    res.status(403).json({ success: false, error: 'HTTPS is required' });
    return;
  }
  next();
}
