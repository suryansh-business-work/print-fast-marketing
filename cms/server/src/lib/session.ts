import type { Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import type { AdminUserDoc } from '../models/AdminUser.js';

export const SESSION_COOKIE = 'pf_cms_session';

export function issueSession(res: Response, user: AdminUserDoc) {
  const token = jwt.sign({ sub: String(user._id), v: user.tokenVersion }, config.jwtSecret, {
    expiresIn: `${config.sessionDays}d`,
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionDays * 24 * 3600 * 1000,
  });
}

export const clearSession = (res: Response) =>
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: config.isProd, sameSite: 'lax', path: '/' });

export function readSession(token: string | undefined): { sub: string; v: number } | null {
  if (!token) return null;
  try {
    const p = jwt.verify(token, config.jwtSecret) as { sub?: string; v?: number };
    return p.sub ? { sub: p.sub, v: p.v ?? 0 } : null;
  } catch {
    return null;
  }
}
