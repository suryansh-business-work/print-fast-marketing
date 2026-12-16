import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { ah, validate } from '../lib/http.js';
import { buildPlan, reportSchema, storeReport, syncTokenOk } from '../lib/domainSync.js';
import { errorHandler } from '../middleware/error.js';

/**
 * Host agent endpoints (deploy/remote/pf-domain-sync.sh). Mounted by index.ts at
 * /api/cms/domains/sync BEFORE the admin API, so neither the session auth nor
 * the admin IP allow-list applies: the shared token is the protection.
 *
 * Nginx proxies /api/cms/ publicly on print-fast.com, so in addition requests
 * that came through a proxy (X-Forwarded-For / X-Real-IP set) are refused. The
 * agent calls 127.0.0.1:9004 directly, without them.
 */
export const domainSyncRouter = Router();

function agentOnly(req: Request, res: Response, next: NextFunction) {
  res.set('Cache-Control', 'no-store');
  if (req.get('x-forwarded-for') || req.get('x-real-ip') || req.get('forwarded')) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!syncTokenOk(req.get('x-pf-sync-token'))) {
    return res.status(401).json({ error: 'Invalid or missing sync token' });
  }
  next();
}

domainSyncRouter.use(agentOnly);
domainSyncRouter.use(express.json({ limit: '1mb' }));

domainSyncRouter.get('/plan', ah(async (_req, res) => {
  res.json(await buildPlan());
}));

domainSyncRouter.post('/report', ah(async (req, res) => {
  const report = await validate(reportSchema, req.body);
  res.json({ ok: true, ...(await storeReport(report)) });
}));

domainSyncRouter.use((_req, res) => res.status(404).json({ error: 'Not found' }));
domainSyncRouter.use(errorHandler);
