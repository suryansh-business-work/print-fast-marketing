import type { NextFunction, Request, Response } from 'express';
import { AdminUser, effectivePermissions, type AdminUserDoc, type Permission } from '../models/AdminUser.js';
import { HttpError } from '../lib/http.js';
import { readSession, SESSION_COOKIE } from '../lib/session.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: AdminUserDoc;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const session = readSession(req.cookies?.[SESSION_COOKIE]);
    if (!session) throw new HttpError(401, 'Please sign in');
    const user = await AdminUser.findById(session.sub);
    if (!user || user.status !== 'active' || user.tokenVersion !== session.v) {
      throw new HttpError(401, 'Your session has ended. Please sign in again.');
    }
    req.admin = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Passes when the signed-in admin holds ANY of the listed permissions. */
export const requirePermission =
  (...perms: Permission[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const have = req.admin ? effectivePermissions(req.admin) : [];
    if (!perms.some((p) => have.includes(p))) {
      return next(new HttpError(403, 'You don’t have access to this section'));
    }
    next();
  };

export const hasPermission = (req: Request, p: Permission) =>
  Boolean(req.admin && effectivePermissions(req.admin).includes(p));
