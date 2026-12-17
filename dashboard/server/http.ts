import type { NextFunction, Request, Response } from 'express';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const asyncRoute =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

/** A single string query value, or undefined. Arrays and objects are refused rather than coerced. */
export function q(req: Request, name: string, max = 100): string | undefined {
  const v = req.query[name];
  if (v === undefined || v === '') return undefined;
  if (typeof v !== 'string' || v.length > max) throw new HttpError(400, `invalid query parameter "${name}"`);
  return v;
}

/** One of the allowed values, or undefined. */
export function qEnum(req: Request, name: string, allowed: readonly string[]): string | undefined {
  const v = q(req, name);
  if (v !== undefined && !allowed.includes(v))
    throw new HttpError(400, `"${name}" must be one of ${allowed.join(', ')}`);
  return v;
}

/** An ISO date or date-time, normalised to UTC ISO; a bare date as "to" covers the whole day. */
export function qDate(req: Request, name: string, endOfDay = false): string | undefined {
  const v = q(req, name, 40);
  if (v === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v) || Number.isNaN(Date.parse(v)))
    throw new HttpError(400, `"${name}" must be an ISO date`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return endOfDay ? `${v}T23:59:59.999Z` : `${v}T00:00:00.000Z`;
  return new Date(v).toISOString();
}

export function qInt(req: Request, name: string, def: number, min: number, max: number): number {
  const v = q(req, name, 10);
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `"${name}" must be ${min}-${max}`);
  return n;
}

/** IDs from our own projections: letters, digits and - _ : . only. */
export function pathId(value: unknown, what: string): string {
  const v = typeof value === 'string' ? value : '';
  if (!/^[\w.:-]{1,200}$/.test(v)) throw new HttpError(400, `invalid ${what}`);
  return v;
}
