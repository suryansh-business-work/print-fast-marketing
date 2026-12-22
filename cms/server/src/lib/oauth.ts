import crypto from 'node:crypto';
import type { Response } from 'express';
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import mongoose from 'mongoose';
import { AdminUser, effectivePermissions, type AdminUserDoc } from '../models/AdminUser.js';
import { McpGrant, McpSecret, OAuthClient, OAuthRequest } from '../models/Mcp.js';

// ---------------------------------------------------------------------------
// OAuth 2.1 authorization server for the MCP connector. An AI client (Claude,
// ChatGPT, …) registers itself, sends the admin to the consent screen in the
// admin portal (/admin/connect/<request>), and receives tokens that act as that
// admin, with that admin's permissions. Personal API tokens (Settings → AI
// connections) are the same tokens without the OAuth dance.
// ---------------------------------------------------------------------------
export const MCP_SCOPE = 'cms';
const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 60 * 24 * 3600 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TTL_MS = 15 * 60 * 1000;

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const newSecret = (prefix: string) => `${prefix}_${crypto.randomBytes(32).toString('base64url')}`;

const clientsStore: OAuthRegisteredClientsStore = {
  async getClient(clientId) {
    const c = await OAuthClient.findOne({ clientId }).lean();
    return (c?.info as OAuthClientInformationFull | undefined) ?? undefined;
  },
  async registerClient(client) {
    const info: OAuthClientInformationFull = {
      ...client,
      client_id: `pf_${crypto.randomBytes(16).toString('hex')}`,
      client_id_issued_at: Math.floor(Date.now() / 1000),
    };
    await OAuthClient.create({ clientId: info.client_id, info });
    return info;
  },
};

async function issueTokens(grantId: mongoose.Types.ObjectId, user: mongoose.Types.ObjectId, clientId: string, scopes: string[], resource = ''): Promise<OAuthTokens> {
  const access = newSecret('pfa');
  const refresh = newSecret('pfr');
  await McpSecret.create([
    { kind: 'access', hash: sha256(access), grant: grantId, user, clientId, scopes, resource, expiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000) },
    { kind: 'refresh', hash: sha256(refresh), grant: grantId, user, clientId, scopes, resource, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
  ]);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(' ') };
}

export const oauthProvider: OAuthServerProvider = {
  get clientsStore() {
    return clientsStore;
  },

  /** Park the request and send the browser to the consent screen in the admin portal. */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    const req = await OAuthRequest.create({
      clientId: client.client_id,
      params: { ...params, resource: params.resource?.toString() ?? '', scopes: params.scopes?.length ? params.scopes : [MCP_SCOPE] },
      expiresAt: new Date(Date.now() + REQUEST_TTL_MS),
    });
    res.redirect(302, `/admin/connect/${req._id}`);
  },

  async challengeForAuthorizationCode(_client, code) {
    const row = await McpSecret.findOne({ kind: 'code', hash: sha256(code) });
    if (!row) throw new InvalidGrantError('Invalid or expired authorization code');
    return row.codeChallenge;
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
    const row = await McpSecret.findOneAndDelete({ kind: 'code', hash: sha256(code) });
    if (!row || row.clientId !== client.client_id || (row.expiresAt && row.expiresAt < new Date())) {
      throw new InvalidGrantError('Invalid or expired authorization code');
    }
    if (redirectUri && row.redirectUri && redirectUri !== row.redirectUri) throw new InvalidGrantError('redirect_uri does not match');
    return issueTokens(row.grant!, row.user, client.client_id, row.scopes, row.resource);
  },

  async exchangeRefreshToken(client, refreshToken) {
    const row = await McpSecret.findOneAndDelete({ kind: 'refresh', hash: sha256(refreshToken) });
    if (!row || row.clientId !== client.client_id || (row.expiresAt && row.expiresAt < new Date())) {
      throw new InvalidGrantError('Invalid or expired refresh token');
    }
    const grant = await McpGrant.findById(row.grant);
    if (!grant || grant.revokedAt) throw new InvalidGrantError('This connection was removed in the PrintFast admin');
    return issueTokens(grant._id, row.user, client.client_id, row.scopes, row.resource);
  },

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const found = await resolveToken(token);
    if (!found) throw new InvalidTokenError('Invalid or expired token');
    return {
      token,
      clientId: found.clientId || 'personal-token',
      scopes: found.scopes.length ? found.scopes : [MCP_SCOPE],
      expiresAt: found.expiresAt ? Math.floor(found.expiresAt.getTime() / 1000) : undefined,
      extra: { userId: String(found.user._id), access: found.access },
    };
  },

  async revokeToken(_client, request) {
    const row = await McpSecret.findOne({ hash: sha256(request.token), kind: { $in: ['access', 'refresh'] } });
    if (row?.grant) await revokeGrant(row.grant);
  },
};

/** Access token or personal token -> the admin it acts for (active accounts only). */
export async function resolveToken(token: string): Promise<{ user: AdminUserDoc; clientId: string; scopes: string[]; expiresAt: Date | null; grantKind: 'oauth' | 'token'; grantName: string; access: string[] | null } | null> {
  if (!/^pf[ap]_[\w-]{20,}$/.test(token)) return null;
  const row = await McpSecret.findOne({ hash: sha256(token), kind: { $in: ['access', 'pat'] } });
  if (!row || (row.expiresAt && row.expiresAt < new Date())) return null;
  const grant = row.grant ? await McpGrant.findById(row.grant) : null;
  if (!grant || grant.revokedAt) return null;
  const user = await AdminUser.findById(row.user);
  if (!user || user.status !== 'active') return null;
  // Throttled "last used" stamp.
  if (!grant.lastUsedAt || Date.now() - grant.lastUsedAt.getTime() > 60_000) {
    await McpGrant.updateOne({ _id: grant._id }, { $set: { lastUsedAt: new Date() } });
  }
  return {
    user,
    clientId: row.clientId,
    scopes: row.scopes,
    expiresAt: row.expiresAt ?? null,
    grantKind: grant.kind as 'oauth' | 'token',
    grantName: grant.name || grant.clientId || '',
    access: grant.access ? [...grant.access] : null,
  };
}

export async function revokeGrant(grantId: mongoose.Types.ObjectId) {
  await McpGrant.updateOne({ _id: grantId }, { $set: { revokedAt: new Date() } });
  await McpSecret.deleteMany({ grant: grantId });
}

// --- consent screen ---------------------------------------------------------
export async function pendingRequest(id: string) {
  if (!mongoose.isValidObjectId(id)) return null;
  const req = await OAuthRequest.findById(id);
  if (!req || req.expiresAt < new Date()) return null;
  const client = (await OAuthClient.findOne({ clientId: req.clientId }).lean())?.info as OAuthClientInformationFull | undefined;
  if (!client) return null;
  return { req, client, params: req.params as AuthorizationParams & { resource: string; scopes: string[] } };
}

const withQuery = (uri: string, q: Record<string, string | undefined>) => {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(q)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
};

/** Admin clicked Allow: create the grant + a one-time code, return where to send the browser. */
export async function approveRequest(id: string, user: AdminUserDoc, access: string[] | null = null): Promise<string | null> {
  const pending = await pendingRequest(id);
  if (!pending) return null;
  const { req, client, params } = pending;
  const grant = await McpGrant.create({
    kind: 'oauth',
    user: user._id,
    clientId: client.client_id,
    name: (client.client_name || new URL(params.redirectUri).host).slice(0, 120),
    scopes: params.scopes,
    ...(access ? { access } : {}),
  });
  const code = newSecret('pfc');
  await McpSecret.create({
    kind: 'code',
    hash: sha256(code),
    grant: grant._id,
    user: user._id,
    clientId: client.client_id,
    scopes: params.scopes,
    codeChallenge: params.codeChallenge,
    redirectUri: params.redirectUri,
    resource: params.resource ?? '',
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  await req.deleteOne();
  return withQuery(params.redirectUri, { code, state: params.state });
}

export async function denyRequest(id: string): Promise<string | null> {
  const pending = await pendingRequest(id);
  if (!pending) return null;
  await pending.req.deleteOne();
  return withQuery(pending.params.redirectUri, { error: 'access_denied', error_description: 'The PrintFast admin denied access', state: pending.params.state });
}

/** Personal API token (shown once). */
export async function createPersonalToken(user: AdminUserDoc, name: string, days: number | null, access: string[] | null = null) {
  const token = newSecret('pfp');
  const expiresAt = days ? new Date(Date.now() + days * 86400_000) : null;
  const grant = await McpGrant.create({ kind: 'token', user: user._id, name, scopes: [MCP_SCOPE], expiresAt, ...(access ? { access } : {}) });
  await McpSecret.create({ kind: 'pat', hash: sha256(token), grant: grant._id, user: user._id, scopes: [MCP_SCOPE], hint: token.slice(-4), expiresAt });
  return { token, grant };
}

export const canUseMcp = (user: AdminUserDoc) => effectivePermissions(user).length > 0;
