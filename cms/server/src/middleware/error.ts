import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { HttpError } from '../lib/http.js';

export function notFoundApi(_req: Request, _res: Response, next: NextFunction) {
  next(new HttpError(404, 'Not found'));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large' : err.message;
    return res.status(413).json({ error: msg });
  }
  const e = err as { code?: number; keyValue?: Record<string, unknown>; type?: string; status?: number };
  if (e?.code === 11000) {
    const field = Object.keys(e.keyValue ?? {})[0] ?? 'value';
    return res.status(409).json({ error: `That ${field} is already in use`, details: { [field]: 'Already in use' } });
  }
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
  if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
  console.error(`[cms] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: 'Something went wrong on the server' });
}
