import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

// OAuth 2.1 for the MCP connector (lib/oauth.ts) and personal API tokens.

/** A client app registered through dynamic client registration (e.g. Claude). */
const clientSchema = new Schema(
  {
    clientId: { type: String, required: true, unique: true },
    info: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);
export const OAuthClient = mongoose.model('OAuthClient', clientSchema);

/** An authorization request waiting for an admin to approve or deny it on the consent screen. */
const requestSchema = new Schema(
  {
    clientId: { type: String, required: true },
    params: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true, minimize: false },
);
export const OAuthRequest = mongoose.model('OAuthRequest', requestSchema);

/** One approved connection: an admin let an app act for them. Tokens hang off it. */
const grantSchema = new Schema(
  {
    kind: { type: String, enum: ['oauth', 'token'], required: true },
    user: { type: Schema.Types.ObjectId, ref: 'AdminUser', required: true, index: true },
    clientId: { type: String, default: '' },
    name: { type: String, default: '' },
    scopes: { type: [String], default: [] },
    /** Access groups (lib/mcpAccess.ts) this connection is limited to. Absent = full access. */
    access: { type: [String], default: undefined },
    lastUsedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
export type McpGrantDoc = HydratedDocument<InferSchemaType<typeof grantSchema>>;
export const McpGrant = mongoose.model('McpGrant', grantSchema);

/** Authorization codes and tokens, stored as SHA-256 hashes only. */
const secretSchema = new Schema(
  {
    kind: { type: String, enum: ['code', 'access', 'refresh', 'pat'], required: true },
    hash: { type: String, required: true, unique: true },
    grant: { type: Schema.Types.ObjectId, ref: 'McpGrant', default: null, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'AdminUser', required: true },
    clientId: { type: String, default: '' },
    scopes: { type: [String], default: [] },
    codeChallenge: { type: String, default: '' },
    redirectUri: { type: String, default: '' },
    resource: { type: String, default: '' },
    /** Last characters, so the admin can tell tokens apart. */
    hint: { type: String, default: '' },
    expiresAt: { type: Date, default: null, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true },
);
export const McpSecret = mongoose.model('McpSecret', secretSchema);
