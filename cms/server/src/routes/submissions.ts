import { Router, type Request } from 'express';
import * as yup from 'yup';
import { Submission, serializeSubmission } from '../models/Submission.js';
import { ah, escapeRegex, HttpError, pageParams, str, validate } from '../lib/http.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export const submissionsRouter = Router();
submissionsRouter.use(requireAuth, requirePermission('forms'));

function buildFilter(q: Request['query']) {
  const filter: Record<string, unknown> = {};
  const form = str(q.form);
  if (form) filter.form = form;
  const status = str(q.status);
  if (['new', 'read', 'archived'].includes(status)) filter.status = status;
  else filter.status = { $ne: 'archived' }; // archived only when asked for
  if (str(q.status) === 'all') delete filter.status;
  const search = str(q.search);
  if (search) filter.searchText = new RegExp(escapeRegex(search), 'i');
  const range: Record<string, Date> = {};
  const from = str(q.from);
  const to = str(q.to);
  if (from && !isNaN(Date.parse(from))) range.$gte = new Date(from);
  if (to && !isNaN(Date.parse(to))) {
    const end = new Date(to);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) end.setUTCHours(23, 59, 59, 999);
    range.$lte = end;
  }
  if (Object.keys(range).length) filter.createdAt = range;
  return filter;
}

submissionsRouter.get('/', ah(async (req, res) => {
  const { page, limit, skip } = pageParams(req.query);
  const filter = buildFilter(req.query);
  const [items, total] = await Promise.all([
    Submission.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Submission.countDocuments(filter),
  ]);
  res.json({ items: items.map(serializeSubmission), total, page, limit });
}));

submissionsRouter.get('/meta', ah(async (_req, res) => {
  const rows = await Submission.aggregate<{ _id: string; total: number; unread: number }>([
    { $group: { _id: '$form', total: { $sum: 1 }, unread: { $sum: { $cond: [{ $eq: ['$status', 'new'] }, 1, 0] } } } },
    { $sort: { _id: 1 } },
  ]);
  res.json({ forms: rows.map((r) => ({ key: r._id, total: r.total, unread: r.unread })) });
}));

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

submissionsRouter.get('/export', ah(async (req, res) => {
  const items = await Submission.find(buildFilter(req.query)).sort({ createdAt: -1 }).limit(50000);
  const keys = new Set<string>();
  items.forEach((s) => Object.keys((s.fields ?? {}) as object).forEach((k) => keys.add(k)));
  const fieldKeys = [...keys];
  const header = ['Submitted at', 'Form', 'Status', ...fieldKeys, 'Page URL', 'Referrer', 'IP', 'User agent'];
  const lines = [header.map(csvCell).join(',')];
  for (const s of items) {
    const f = (s.fields ?? {}) as Record<string, string>;
    const createdAt = (s as unknown as { createdAt: Date }).createdAt.toISOString();
    lines.push(
      [createdAt, s.form, s.status, ...fieldKeys.map((k) => f[k] ?? ''), s.pageUrl, s.referrer, s.ip, s.userAgent]
        .map(csvCell)
        .join(','),
    );
  }
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="printfast-form-submissions-${stamp}.csv"`);
  res.send(`\uFEFF${lines.join('\r\n')}`);
}));

submissionsRouter.post('/bulk', ah(async (req, res) => {
  const body = await validate(yup.object({
    ids: yup.array(yup.string().required()).min(1, 'Select at least one submission').max(1000).required(),
    action: yup.string().oneOf(['read', 'archive', 'delete'] as const).required(),
  }), req.body);
  const filter = { _id: { $in: body.ids } };
  const r = body.action === 'delete'
    ? await Submission.deleteMany(filter)
    : await Submission.updateMany(filter, { status: body.action === 'read' ? 'read' : 'archived' });
  res.json({ affected: 'deletedCount' in r ? r.deletedCount : r.modifiedCount });
}));

async function find(id: string) {
  const s = await Submission.findById(id).catch(() => null);
  if (!s) throw new HttpError(404, 'Submission not found');
  return s;
}

submissionsRouter.get('/:id', ah(async (req, res) => {
  res.json({ submission: serializeSubmission(await find(String(req.params.id))) });
}));

submissionsRouter.patch('/:id', ah(async (req, res) => {
  const { status } = await validate(yup.object({ status: yup.string().oneOf(['new', 'read', 'archived'] as const).required() }), req.body);
  const s = await find(String(req.params.id));
  s.status = status;
  await s.save();
  res.json({ submission: serializeSubmission(s) });
}));

submissionsRouter.delete('/:id', ah(async (req, res) => {
  await (await find(String(req.params.id))).deleteOne();
  res.status(204).end();
}));
