import { Router } from 'express';
import * as yup from 'yup';
import { AdminUser, PERMISSIONS, serializeUser, type AdminUserDoc } from '../models/AdminUser.js';
import { Token } from '../models/Token.js';
import { ah, HttpError, validate } from '../lib/http.js';
import { sendMail } from '../lib/mailer.js';
import { inviteEmail } from '../lib/emails.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { createOneTimeToken } from './auth.js';

export const adminsRouter = Router();
adminsRouter.use(requireAuth, requirePermission('admins'));

const LABELS: Record<string, string> = {
  blogs: 'Blog management',
  pages: 'Website pages',
  forms: 'Form submissions',
  settings: 'Settings',
  admins: 'Admin users',
};

const permissionsField = yup
  .array(yup.string().oneOf([...PERMISSIONS]).required())
  .min(1, 'Pick at least one permission')
  .required('Pick at least one permission');

async function sendInvite(user: AdminUserDoc, inviter: AdminUserDoc) {
  const token = await createOneTimeToken(user, 'invite', 7 * 24 * 3600 * 1000);
  await sendMail({
    to: user.email,
    ...inviteEmail({
      name: user.name,
      email: user.email,
      inviterName: inviter.name || inviter.email,
      token,
      permissions: (user.permissions as string[]).map((p) => LABELS[p] ?? p),
    }),
  });
}

adminsRouter.get('/', ah(async (_req, res) => {
  const users = await AdminUser.find().sort({ role: -1, createdAt: 1 });
  const names = new Map(users.map((u) => [String(u._id), u.name || u.email]));
  res.json({ items: users.map((u) => serializeUser(u, u.invitedBy ? names.get(String(u.invitedBy)) ?? null : null)) });
}));

adminsRouter.post('/invite', ah(async (req, res) => {
  const body = await validate(yup.object({
    email: yup.string().trim().lowercase().email('Enter a valid e-mail').required('E-mail is required'),
    name: yup.string().trim().max(80).default(''),
    permissions: permissionsField,
  }), req.body);
  if (await AdminUser.exists({ email: body.email })) {
    throw new HttpError(409, 'An admin with this e-mail already exists', { email: 'Already an admin' });
  }
  const user = await AdminUser.create({
    email: body.email,
    name: body.name,
    role: 'admin',
    permissions: body.permissions,
    status: 'invited',
    invitedBy: req.admin!._id,
  });
  try {
    await sendInvite(user, req.admin!);
  } catch (err) {
    // No half-created invites: if the e-mail can't go out, nothing is saved.
    await Token.deleteMany({ user: user._id });
    await user.deleteOne();
    throw err;
  }
  res.status(201).json({ user: serializeUser(user, req.admin!.name || req.admin!.email) });
}));

async function editable(id: string, actor: AdminUserDoc) {
  const user = await AdminUser.findById(id).catch(() => null);
  if (!user) throw new HttpError(404, 'Admin not found');
  if (user.role === 'owner') throw new HttpError(403, 'The owner account can’t be changed here');
  if (String(user._id) === String(actor._id)) throw new HttpError(403, 'You can’t change your own access');
  return user;
}

adminsRouter.patch('/:id', ah(async (req, res) => {
  const body = await validate(yup.object({
    name: yup.string().trim().max(80),
    permissions: permissionsField.optional().default(undefined),
    status: yup.string().oneOf(['active', 'disabled'] as const),
  }), req.body);
  const user = await editable(String(req.params.id), req.admin!);
  if (body.name !== undefined) user.name = body.name;
  if (body.permissions) user.permissions = body.permissions;
  if (body.status) {
    if (user.status === 'invited' && body.status === 'active') {
      throw new HttpError(400, 'This admin hasn’t accepted the invitation yet');
    }
    if (body.status !== user.status) user.tokenVersion += 1; // sign them out everywhere
    user.status = body.status;
  }
  await user.save();
  res.json({ user: serializeUser(user) });
}));

adminsRouter.post('/:id/resend-invite', ah(async (req, res) => {
  const user = await editable(String(req.params.id), req.admin!);
  if (user.status !== 'invited') throw new HttpError(400, 'This admin has already accepted the invitation');
  await sendInvite(user, req.admin!);
  res.status(204).end();
}));

adminsRouter.delete('/:id', ah(async (req, res) => {
  const user = await editable(String(req.params.id), req.admin!);
  await Token.deleteMany({ user: user._id });
  await user.deleteOne();
  res.status(204).end();
}));
