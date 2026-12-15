import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const PERMISSIONS = ['blogs', 'pages', 'forms', 'settings', 'admins'] as const;
export type Permission = (typeof PERMISSIONS)[number];

const schema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, default: '', trim: true },
    passwordHash: { type: String, default: null },
    role: { type: String, enum: ['owner', 'admin'], default: 'admin' },
    permissions: { type: [String], enum: PERMISSIONS, default: [] },
    status: { type: String, enum: ['active', 'invited', 'disabled'], default: 'invited' },
    lastLoginAt: { type: Date, default: null },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    // Bumped on password change / disable: every session minted earlier stops working.
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type AdminUserDoc = HydratedDocument<InferSchemaType<typeof schema>>;
export const AdminUser = mongoose.model('AdminUser', schema);

export const effectivePermissions = (u: Pick<AdminUserDoc, 'role' | 'permissions'>): Permission[] =>
  u.role === 'owner' ? [...PERMISSIONS] : (u.permissions as Permission[]);

export const serializeUser = (u: AdminUserDoc, invitedByName: string | null = null) => ({
  id: String(u._id),
  email: u.email,
  name: u.name,
  role: u.role,
  permissions: effectivePermissions(u),
  status: u.status,
  lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
  invitedBy: invitedByName,
  createdAt: (u as unknown as { createdAt: Date }).createdAt.toISOString(),
});
