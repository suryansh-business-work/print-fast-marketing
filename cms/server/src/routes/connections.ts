import { Router, type NextFunction, type Request, type Response } from 'express';
import * as yup from 'yup';
import { config } from '../config.js';
import { ah, HttpError, validate } from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import { approveRequest, canUseMcp, createPersonalToken, denyRequest, pendingRequest, revokeGrant } from '../lib/oauth.js';
import { McpGrant, McpSecret, type McpGrantDoc } from '../models/Mcp.js';
import { effectivePermissions } from '../models/AdminUser.js';
import { ACCESS_GROUPS, ACCESS_PRESETS, sanitizeAccess } from '../lib/mcpAccess.js';

/** AI connections (MCP): the consent screen, connected apps and personal tokens. */
export const connectionsRouter = Router();

export const MCP_PATH = '/api/cms/mcp';
export const mcpUrl = () => `${config.publicUrl}${MCP_PATH}`;

// A token must never approve apps or mint more tokens: signed-in browser sessions only.
const sessionOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.get('authorization') ? next(new HttpError(403, 'Sign in to the admin portal to manage AI connections')) : next();

connectionsRouter.use(sessionOnly, requireAuth);

const serializeGrant = (g: McpGrantDoc, hint = '') => ({
  id: String(g._id),
  kind: g.kind,
  name: g.name,
  clientId: g.clientId,
  hint,
  createdAt: (g as unknown as { createdAt: Date }).createdAt,
  lastUsedAt: g.lastUsedAt,
  expiresAt: g.expiresAt,
  /** null = full access; otherwise the access groups it is limited to. */
  access: g.access ? [...g.access] : null,
});

connectionsRouter.get('/', ah(async (req, res) => {
  const grants = await McpGrant.find({ user: req.admin!._id, revokedAt: null }).sort({ createdAt: -1 });
  const live = grants.filter((g) => !g.expiresAt || g.expiresAt > new Date());
  const hints = new Map(
    (await McpSecret.find({ grant: { $in: live.map((g) => g._id) }, kind: 'pat' }).lean()).map((s) => [String(s.grant), s.hint]),
  );
  res.json({
    mcpUrl: mcpUrl(),
    permissions: effectivePermissions(req.admin!),
    accessGroups: ACCESS_GROUPS.map(({ key, area, label, description, risky, tools }) => ({ key, area, label, description, risky: !!risky, tools })),
    accessPresets: ACCESS_PRESETS,
    items: live.map((g) => serializeGrant(g, hints.get(String(g._id)) ?? '')),
  });
}));

// --- consent screen (/admin/connect/:id) -----------------------------------------
connectionsRouter.get('/requests/:id', ah(async (req, res) => {
  const pending = await pendingRequest(String(req.params.id));
  if (!pending) throw new HttpError(404, 'This connection request has expired. Start connecting again from your AI app.');
  const { client, params } = pending;
  res.json({
    request: {
      id: String(pending.req._id),
      clientName: client.client_name || new URL(params.redirectUri).host,
      clientUri: client.client_uri ?? '',
      logoUri: client.logo_uri ?? '',
      redirectHost: new URL(params.redirectUri).host,
      scopes: params.scopes,
      permissions: effectivePermissions(req.admin!),
      canApprove: canUseMcp(req.admin!),
      accessGroups: ACCESS_GROUPS.map(({ key, area, label, description, risky }) => ({ key, area, label, description, risky: !!risky })),
      accessPresets: ACCESS_PRESETS,
    },
  });
}));

connectionsRouter.post('/requests/:id/approve', ah(async (req, res) => {
  if (!canUseMcp(req.admin!)) throw new HttpError(403, 'Your account has no permissions to share');
  const redirect = await approveRequest(String(req.params.id), req.admin!, sanitizeAccess(req.body?.access));
  if (!redirect) throw new HttpError(404, 'This connection request has expired. Start connecting again from your AI app.');
  res.json({ redirect });
}));

connectionsRouter.post('/requests/:id/deny', ah(async (req, res) => {
  const redirect = await denyRequest(String(req.params.id));
  if (!redirect) throw new HttpError(404, 'This connection request has expired.');
  res.json({ redirect });
}));

// --- personal tokens ---------------------------------------------------------------
connectionsRouter.post('/tokens', ah(async (req, res) => {
  const input = await validate(
    yup.object({
      name: yup.string().trim().required('Give the token a name').max(80, 'Keep the name under 80 characters'),
      days: yup.number().nullable().oneOf([7, 30, 90, 365, null], 'Pick an expiry').default(90),
      access: yup.array(yup.string().required()).nullable().default(null),
    }),
    req.body,
  );
  if (!canUseMcp(req.admin!)) throw new HttpError(403, 'Your account has no permissions to share');
  const { token, grant } = await createPersonalToken(req.admin!, input.name, input.days ?? null, sanitizeAccess(input.access));
  res.status(201).json({ token, item: serializeGrant(grant, token.slice(-4)) });
}));

// Change what a connection may do without reconnecting it.
connectionsRouter.patch('/:id', ah(async (req, res) => {
  const grant = await McpGrant.findOne({ _id: String(req.params.id), user: req.admin!._id, revokedAt: null }).catch(() => null);
  if (!grant) throw new HttpError(404, 'Connection not found');
  const access = sanitizeAccess(req.body?.access);
  if (access) await McpGrant.updateOne({ _id: grant._id }, { $set: { access } });
  else await McpGrant.updateOne({ _id: grant._id }, { $unset: { access: 1 } });
  const fresh = await McpGrant.findById(grant._id);
  res.json({ item: serializeGrant(fresh!) });
}));

connectionsRouter.delete('/:id', ah(async (req, res) => {
  const grant = await McpGrant.findOne({ _id: String(req.params.id), user: req.admin!._id }).catch(() => null);
  if (!grant) throw new HttpError(404, 'Connection not found');
  await revokeGrant(grant._id);
  res.json({ ok: true });
}));
