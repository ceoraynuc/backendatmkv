import { isValidObjectId } from 'mongoose';

import { badRequest } from './http';

/******************************************************************************
  Small request validators. Each one reads a value from a plain object
  (req.body, req.query or req.params), checks it and returns a typed value or
  throws a 400 RouteError with a readable message. Only primitive values are
  accepted, so objects such as { "$gt": "" } can never reach a Mongo query.
******************************************************************************/

type Source = Record<string, unknown> | undefined | null;

interface StrOpts {
  min?: number;
  max?: number;
  pattern?: RegExp;
  label?: string;
}

function labelOf(key: string, opts?: { label?: string }): string {
  return opts?.label ?? key;
}

export function optStr(src: Source, key: string, opts: StrOpts = {}): string | undefined {
  const value = src?.[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') {
    throw badRequest(`${labelOf(key, opts)} must be a string`);
  }
  const trimmed = value.trim();
  const max = opts.max ?? 5000;
  if (opts.min !== undefined && trimmed.length < opts.min) {
    throw badRequest(`${labelOf(key, opts)} must be at least ${opts.min} characters`);
  }
  if (trimmed.length > max) {
    throw badRequest(`${labelOf(key, opts)} must be at most ${max} characters`);
  }
  if (opts.pattern && !opts.pattern.test(trimmed)) {
    throw badRequest(`${labelOf(key, opts)} is not valid`);
  }
  return trimmed;
}

export function reqStr(src: Source, key: string, opts: StrOpts = {}): string {
  const value = optStr(src, key, opts);
  if (value === undefined || value === '') {
    throw badRequest(`${labelOf(key, opts)} is required`);
  }
  return value;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function reqEmail(src: Source, key = 'email'): string {
  return reqStr(src, key, { max: 254, pattern: EMAIL_RE, label: 'Email' }).toLowerCase();
}

export function optNum(
  src: Source,
  key: string,
  opts: { min?: number; max?: number; integer?: boolean; label?: string } = {},
): number | undefined {
  const raw = src?.[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  const label = labelOf(key, opts);
  if (!Number.isFinite(value)) throw badRequest(`${label} must be a number`);
  if (opts.integer && !Number.isInteger(value)) throw badRequest(`${label} must be a whole number`);
  if (opts.min !== undefined && value < opts.min) throw badRequest(`${label} must be at least ${opts.min}`);
  if (opts.max !== undefined && value > opts.max) throw badRequest(`${label} must be at most ${opts.max}`);
  return value;
}

export function reqNum(
  src: Source,
  key: string,
  opts: { min?: number; max?: number; integer?: boolean; label?: string } = {},
): number {
  const value = optNum(src, key, opts);
  if (value === undefined) throw badRequest(`${labelOf(key, opts)} is required`);
  return value;
}

export function optBool(src: Source, key: string): boolean | undefined {
  const raw = src?.[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw === 'boolean') return raw;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw badRequest(`${key} must be true or false`);
}

export function optOneOf<T extends string>(
  src: Source,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = optStr(src, key, { max: 100 });
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) {
    throw badRequest(`${key} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

export function reqOneOf<T extends string>(src: Source, key: string, allowed: readonly T[]): T {
  const value = optOneOf(src, key, allowed);
  if (value === undefined) throw badRequest(`${key} is required`);
  return value;
}

export function optDate(src: Source, key: string): Date | undefined {
  const value = optStr(src, key, { max: 64 });
  if (value === undefined) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw badRequest(`${key} must be a valid date`);
  return date;
}

/** Validate a MongoDB ObjectId (from params, body or query). */
export function reqId(src: Source, key: string, label = key): string {
  const value = src?.[key];
  if (typeof value !== 'string' || !isValidObjectId(value) || value.length !== 24) {
    throw badRequest(`${label} is not a valid id`);
  }
  return value;
}

export function optId(src: Source, key: string, label = key): string | undefined {
  const value = src?.[key];
  if (value === undefined || value === null || value === '') return undefined;
  return reqId(src, key, label);
}

export function optStrArray(
  src: Source,
  key: string,
  opts: { maxItems?: number; maxLength?: number } = {},
): string[] | undefined {
  const value = src?.[key];
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw badRequest(`${key} must be a list`);
  if (value.length > (opts.maxItems ?? 100)) throw badRequest(`${key} has too many items`);
  return value.map((item, i) => {
    if (typeof item !== 'string') throw badRequest(`${key}[${i}] must be a string`);
    const trimmed = item.trim();
    if (trimmed.length > (opts.maxLength ?? 500)) throw badRequest(`${key}[${i}] is too long`);
    return trimmed;
  });
}

/** Escape a user string for use inside a RegExp (search boxes). */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
