import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as yup from 'yup';
import { ah, HttpError, validate } from '../lib/http.js';
import { featureOn, requireFeature, requireUnlocked } from '../lib/features.js';
import { MAX_COMMAND_LENGTH, runCommand, safeDirectory, startDirectory, suggestions, terminalInfo } from '../lib/terminal.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

/**
 * Settings → Server → Terminal. A shell command on the CMS container, so every door is shut at once:
 *   1. the Terminal switch in Settings → Advanced (off until someone switches it on),
 *   2. a signed-in portal session of an OWNER: API tokens and AI (MCP) apps never reach this,
 *   3. the advanced password (X-PF-Advanced token, 30 minutes),
 *   4. one command at a time per person, and a rate limit.
 * Every command is written to the server log with who ran it.
 */
export const terminalRouter = Router();
terminalRouter.use(requireAuth, requirePermission('settings'), requireFeature('server.terminal'));
terminalRouter.use((req, _res, next) => {
  if (req.via !== 'admin') return next(new HttpError(403, 'The terminal can only be used from the admin portal.'));
  if (req.admin?.role !== 'owner') return next(new HttpError(403, 'Only an owner can use the terminal.'));
  next();
});
terminalRouter.use(requireUnlocked);

terminalRouter.get('/', ah(async (_req, res) => {
  res.json({ ...terminalInfo(), suggestions: featureOn('server.terminal.suggestions') ? suggestions() : [] });
}));

const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many commands. Wait a minute.' } });
const running = new Set<string>();

const execSchema = yup.object({
  command: yup.string().trim().required('Type a command').max(MAX_COMMAND_LENGTH, `At most ${MAX_COMMAND_LENGTH} characters`),
  cwd: yup.string().max(1024).default(''),
});

terminalRouter.post('/exec', limiter, ah(async (req, res) => {
  const { command, cwd } = await validate(execSchema, req.body);
  const who = String(req.admin!._id);
  if (running.has(who)) throw new HttpError(409, 'A command is still running. Wait for it to finish.');

  const dir = safeDirectory(cwd || startDirectory());
  // The audit trail: who, from where, in which folder, what.
  console.warn(`[terminal] ${req.admin!.email} ip=${req.ip} cwd=${dir} cmd=${JSON.stringify(command.slice(0, 400))}`);

  running.add(who);
  try {
    res.json(await runCommand(command, dir));
  } finally {
    running.delete(who);
  }
}));
