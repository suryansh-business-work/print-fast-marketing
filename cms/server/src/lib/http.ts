import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ValidationError, type AnySchema, type InferType } from 'yup';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: Record<string, string>,
  ) {
    super(message);
  }
}

/** Express 4 does not forward rejected promises — this does. */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** Validate + cast with Yup; field errors come back as `details` for inline display. */
export async function validate<S extends AnySchema>(schema: S, input: unknown): Promise<InferType<S>> {
  try {
    return await schema.validate(input, { abortEarly: false, stripUnknown: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      const details: Record<string, string> = {};
      for (const e of err.inner.length ? err.inner : [err]) {
        if (e.path && !details[e.path]) details[e.path] = e.message;
      }
      const first = Object.values(details)[0] ?? err.message;
      throw new HttpError(400, first, details);
    }
    throw err;
  }
}

export const pageParams = (q: Request['query'], maxLimit = 100) => {
  const page = Math.max(1, parseInt(String(q.page ?? '1'), 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(String(q.limit ?? '20'), 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const maskEmail = (email: string) => {
  const [user, domain] = email.split('@');
  if (!domain) return email;
  const shown = user.length <= 2 ? user[0] : user.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(1, user.length - shown.length))}@${domain}`;
};

export const passwordRule = (s: import('yup').StringSchema) =>
  s
    .min(8, 'Use at least 8 characters')
    .max(128, 'Use at most 128 characters')
    .matches(/[A-Za-z]/, 'Include at least one letter')
    .matches(/[0-9]/, 'Include at least one number');
