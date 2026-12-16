import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import * as yup from 'yup';
import { AdminUser, serializeUser, type AdminUserDoc } from '../models/AdminUser.js';
import { Token } from '../models/Token.js';
import { getSettingsDoc } from '../models/Setting.js';
import { ah, HttpError, maskEmail, passwordRule, validate } from '../lib/http.js';
import { hashToken, randomToken } from '../lib/crypto.js';
import { clearSession, issueSession } from '../lib/session.js';
import { sendMail } from '../lib/mailer.js';
import { credentialsEmail, resetEmail } from '../lib/emails.js';
import { requireAuth } from '../middleware/auth.js';
import { loginAttemptsLimit } from '../lib/preferences.js';

export const authRouter = Router();

// Attempts per 15 minutes: Settings → Site preferences → Security.
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: () => loginAttemptsLimit(), standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });
const mailLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many e-mails requested. Try again in an hour.' } });

const emailField = yup.string().trim().lowercase().email('Enter a valid e-mail').required('E-mail is required');

export async function createOneTimeToken(user: AdminUserDoc, type: 'invite' | 'reset', ttlMs: number) {
  await Token.deleteMany({ user: user._id, type, usedAt: null });
  const token = randomToken();
  await Token.create({ type, user: user._id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttlMs) });
  return token;
}

async function consumeToken(token: string, type: 'invite' | 'reset') {
  const doc = await Token.findOne({ tokenHash: hashToken(token), type });
  if (!doc || doc.usedAt) throw new HttpError(410, 'This link has already been used or is invalid');
  if (doc.expiresAt.getTime() < Date.now()) throw new HttpError(410, 'This link has expired. Ask for a new one.');
  const user = await AdminUser.findById(doc.user);
  if (!user) throw new HttpError(404, 'Account not found');
  return { doc, user };
}

authRouter.post('/login', loginLimiter, ah(async (req, res) => {
  const body = await validate(yup.object({ email: emailField, password: yup.string().required('Password is required') }), req.body);
  const user = await AdminUser.findOne({ email: body.email });
  const ok = user?.passwordHash ? await bcrypt.compare(body.password, user.passwordHash) : false;
  if (!user || !ok) throw new HttpError(401, 'Incorrect e-mail or password');
  if (user.status === 'disabled') throw new HttpError(403, 'This account has been disabled');
  if (user.status === 'invited') throw new HttpError(403, 'Accept your invitation e-mail to activate this account');
  user.lastLoginAt = new Date();
  await user.save();
  issueSession(res, user);
  res.json({ user: serializeUser(user) });
}));

authRouter.post('/logout', (_req, res) => {
  clearSession(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, ah(async (req, res) => {
  res.json({ user: serializeUser(req.admin!) });
}));

// "Send credentials to admin email": the owner's sign-in e-mail plus a one-time
// set-password link go to the admin e-mail configured in Settings. Passwords are
// hashed, so the link is how a forgotten one is replaced.
authRouter.post('/send-credentials', mailLimiter, ah(async (_req, res) => {
  const owner = await AdminUser.findOne({ role: 'owner' }).sort({ createdAt: 1 });
  if (!owner) throw new HttpError(404, 'No admin account exists yet');
  const settings = await getSettingsDoc();
  const to = settings.general?.adminEmail || owner.email;
  const token = await createOneTimeToken(owner, 'reset', 60 * 60 * 1000);
  const mail = credentialsEmail({ loginEmail: owner.email, token });
  await sendMail({ to, ...mail });
  res.json({ sentTo: maskEmail(to) });
}));

authRouter.post('/forgot-password', mailLimiter, ah(async (req, res) => {
  const { email } = await validate(yup.object({ email: emailField }), req.body);
  const user = await AdminUser.findOne({ email, status: 'active' });
  if (user) {
    const token = await createOneTimeToken(user, 'reset', 60 * 60 * 1000);
    // Swallow delivery errors: the response must not reveal whether the account exists.
    await sendMail({ to: user.email, ...resetEmail({ name: user.name, token }) }).catch((e) =>
      console.error('[cms] reset mail failed:', (e as Error).message));
  }
  res.status(204).end();
}));

authRouter.post('/reset-password', ah(async (req, res) => {
  const body = await validate(yup.object({
    token: yup.string().required('Missing token'),
    password: passwordRule(yup.string()).required('Password is required'),
  }), req.body);
  const { doc, user } = await consumeToken(body.token, 'reset');
  user.passwordHash = await bcrypt.hash(body.password, 12);
  user.tokenVersion += 1;
  if (user.status === 'invited') user.status = 'active';
  await user.save();
  doc.usedAt = new Date();
  await doc.save();
  res.status(204).end();
}));

authRouter.get('/invite/:token', ah(async (req, res) => {
  const { user } = await consumeToken(String(req.params.token), 'invite');
  if (user.status !== 'invited') throw new HttpError(410, 'This invitation has already been accepted');
  res.json({ email: user.email, name: user.name });
}));

authRouter.post('/accept-invite', ah(async (req, res) => {
  const body = await validate(yup.object({
    token: yup.string().required('Missing token'),
    name: yup.string().trim().required('Your name is required').max(80),
    password: passwordRule(yup.string()).required('Password is required'),
  }), req.body);
  const { doc, user } = await consumeToken(body.token, 'invite');
  if (user.status !== 'invited') throw new HttpError(410, 'This invitation has already been accepted');
  user.name = body.name;
  user.passwordHash = await bcrypt.hash(body.password, 12);
  user.status = 'active';
  user.lastLoginAt = new Date();
  user.tokenVersion += 1;
  await user.save();
  doc.usedAt = new Date();
  await doc.save();
  issueSession(res, user);
  res.json({ user: serializeUser(user) });
}));

authRouter.post('/change-password', requireAuth, ah(async (req, res) => {
  const body = await validate(yup.object({
    currentPassword: yup.string().required('Current password is required'),
    newPassword: passwordRule(yup.string()).required('New password is required'),
  }), req.body);
  const user = req.admin!;
  if (!user.passwordHash || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
    throw new HttpError(400, 'Current password is incorrect', { currentPassword: 'Current password is incorrect' });
  }
  user.passwordHash = await bcrypt.hash(body.newPassword, 12);
  user.tokenVersion += 1;
  await user.save();
  issueSession(res, user); // keep this browser signed in; every other session ends
  res.status(204).end();
}));

authRouter.patch('/profile', requireAuth, ah(async (req, res) => {
  const body = await validate(yup.object({ name: yup.string().trim().required('Name is required').max(80) }), req.body);
  req.admin!.name = body.name;
  await req.admin!.save();
  res.json({ user: serializeUser(req.admin!) });
}));
