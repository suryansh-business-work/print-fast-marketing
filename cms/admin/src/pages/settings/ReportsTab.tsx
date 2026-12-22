import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Link,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import ChipListField from '../../components/ChipListField';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { FORM_MODES } from '../../utils/forms';
import { formatDateTime, timeAgo } from '../../utils/format';
import { useFeatures } from '../../features/FeaturesContext';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors } from './seo/seoSettingsForm';

// Server: cms/server/src/lib/digest.ts (same rules), routes/digest.ts (/settings/digest).
const EMAIL = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]{2,}$/;
const SECTIONS = [
  { key: 'stats', label: 'Numbers', hint: 'Submissions, unread, posts and pages published' },
  { key: 'insights', label: 'What needs your eye', hint: 'The written insights from the dashboard' },
  { key: 'trend', label: 'Submissions over time', hint: 'A small trend line' },
  { key: 'forms', label: 'Submissions by form', hint: 'Top forms' },
  { key: 'pages', label: 'Pages that bring enquiries', hint: 'Top pages' },
  { key: 'recent', label: 'Latest submissions', hint: 'Names and times of the last five (contains visitor names)' },
] as const;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface Channel {
  id: string;
  name: string;
}

interface Values {
  enabled: boolean;
  frequency: 'daily' | 'weekly';
  time: string;
  weekday: number;
  days: 7 | 30 | 90;
  sections: Record<(typeof SECTIONS)[number]['key'], boolean>;
  email: { enabled: boolean; recipients: string[]; subjectPrefix: string };
  slack: { enabled: boolean; mode: 'bot' | 'webhook'; botToken: string; webhookUrl: string; channels: Channel[] };
}

interface RunInfo {
  at: string;
  trigger: 'schedule' | 'manual' | 'test';
  ok: boolean;
  email: { sent: number; error: string } | null;
  slack: { posted: number; error: string } | null;
}

interface Overview {
  digest: Omit<Values, 'slack'> & { slack: { enabled: boolean; mode: 'bot' | 'webhook'; hasBotToken: boolean; hasWebhook: boolean; channels: Channel[] }; lastRun: RunInfo | null };
  smtpReady: boolean;
  timeZone: string;
  nextRun: string | null;
}

const schema = yup.object({
  enabled: yup.boolean().defined(),
  frequency: yup.string().oneOf(['daily', 'weekly']).defined(),
  time: yup.string().matches(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a time').defined(),
  weekday: yup.number().defined(),
  days: yup.number().defined(),
  sections: yup.object().defined(),
  email: yup.object({
    enabled: yup.boolean().defined(),
    recipients: yup.array(yup.string().trim().required().test('email', ({ value }) => `“${value}” is not a valid email address`, (v) => EMAIL.test(v.toLowerCase()))).max(20, 'Up to 20 addresses').defined(),
    subjectPrefix: yup.string().trim().max(80, 'Keep it under 80 characters').defined(),
  }),
  slack: yup.object({
    enabled: yup.boolean().defined(),
    mode: yup.string().oneOf(['bot', 'webhook']).defined(),
    botToken: yup.string().trim().max(300).test('bot', 'A Slack bot token starts with xoxb-', (v) => !v || /^xoxb-[\w-]+$/.test(v)).defined(),
    webhookUrl: yup.string().trim().max(400).test('hook', 'Paste the full https://hooks.slack.com/… link', (v) => !v || /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\//.test(v)).defined(),
    channels: yup.array().max(10, 'Up to 10 channels').defined(),
  }),
});

const toValues = (d: Overview['digest']): Values => ({
  enabled: d.enabled,
  frequency: d.frequency,
  time: d.time,
  weekday: d.weekday,
  days: d.days,
  sections: d.sections,
  email: d.email,
  slack: { enabled: d.slack.enabled, mode: d.slack.mode, botToken: '', webhookUrl: '', channels: d.slack.channels },
});

function RunSummary({ run }: { run: RunInfo }) {
  const parts: string[] = [];
  if (run.email) parts.push(run.email.error ? `Email: ${run.email.error}` : `Email sent to ${run.email.sent}`);
  if (run.slack) parts.push(run.slack.error ? `Slack: ${run.slack.error}` : `Posted to ${run.slack.posted} Slack ${run.slack.posted === 1 ? 'channel' : 'channels'}`);
  return (
    <Alert severity={run.ok ? 'success' : 'error'} sx={{ wordBreak: 'break-word' }}>
      <strong>{run.trigger === 'schedule' ? 'Last scheduled report' : run.trigger === 'test' ? 'Last test' : 'Last report sent by hand'}</strong> · {timeAgo(run.at)} ({formatDateTime(run.at)})
      <br />
      {parts.join(' · ') || 'Nothing was sent.'}
    </Alert>
  );
}

export default function ReportsTab() {
  const { on } = useFeatures();
  const emailOn = on('digest.email');
  const slackOn = on('digest.slack');
  const scheduleOn = on('digest.schedule');
  const previewOn = on('digest.preview');
  const sendOn = on('digest.sendNow');
  const notify = useNotify();
  const [info, setInfo] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preview' | 'me' | 'all' | 'channels' | 'webhook' | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [channelOptions, setChannelOptions] = useState<Array<Channel & { private?: boolean; member?: boolean }>>([]);
  const [slackNote, setSlackNote] = useState<{ ok: boolean; text: string } | null>(null);

  const { control, handleSubmit, reset, getValues, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
  });

  const load = useCallback(async () => {
    try {
      const r = await api.get<Overview>('/settings/digest');
      setInfo(r);
      reset(toValues(r.digest));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [reset]);
  useEffect(() => void load(), [load]);

  const enabled = useWatch({ control, name: 'enabled' });
  const frequency = useWatch({ control, name: 'frequency' });
  const emailEnabled = useWatch({ control, name: 'email.enabled' });
  const slackEnabled = useWatch({ control, name: 'slack.enabled' });
  const mode = useWatch({ control, name: 'slack.mode' });
  const botToken = useWatch({ control, name: 'slack.botToken' });
  const webhookUrl = useWatch({ control, name: 'slack.webhookUrl' });

  const body = (v: Values) => ({ ...v, email: { ...v.email, recipients: [...new Set(v.email.recipients.map((r) => r.trim().toLowerCase()))] } });

  const onSubmit = async (values: Values) => {
    setError(null);
    try {
      const r = await api.put<Overview>('/settings/digest', body(values));
      setInfo(r);
      reset(toValues(r.digest));
      notify('Report settings saved');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  };

  const showPreview = async () => {
    setBusy('preview');
    try {
      setPreview(await api.post<{ subject: string; html: string }>('/settings/digest/preview', body(getValues())));
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const send = async (target: 'me' | 'all') => {
    setBusy(target);
    setConfirmAll(false);
    try {
      const r = await api.post<Overview & { run: RunInfo }>('/settings/digest/send', { target });
      setInfo(r);
      notify(r.run.ok ? (target === 'me' ? 'Test report sent to you' : 'Report sent') : 'Some of it could not be sent. See the details below.', r.run.ok ? 'success' : 'error');
      if (target === 'me') setInfo((cur) => (cur ? { ...cur, digest: { ...cur.digest, lastRun: r.run } } : cur));
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const loadChannels = async () => {
    setBusy('channels');
    setSlackNote(null);
    try {
      const r = await api.post<{ team: string; bot: string; channels: Array<Channel & { private: boolean; member: boolean }> }>('/settings/digest/slack/channels', { botToken });
      setChannelOptions(r.channels);
      setSlackNote({ ok: true, text: `Connected to ${r.team || 'Slack'} as ${r.bot}. ${r.channels.length} channels found.` });
    } catch (err) {
      setSlackNote({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const testWebhook = async () => {
    setBusy('webhook');
    setSlackNote(null);
    try {
      await api.post('/settings/digest/slack/webhook-test', { webhookUrl });
      setSlackNote({ ok: true, text: 'A hello message was posted to the channel.' });
    } catch (err) {
      setSlackNote({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  if (!info) return error ? <Alert severity="error">{error}</Alert> : <LoadingScreen />;
  const saved = info.digest;
  const dirty = formState.isDirty;
  const smtpMissing = emailOn && emailEnabled && !info.smtpReady;

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)} sx={{ maxWidth: 860 }}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}
        {saved.lastRun && <RunSummary run={saved.lastRun} />}
        {smtpMissing && (
          <Alert severity="warning">
            Email (SMTP) isn’t set up yet, so the email part cannot be sent. Set it up under{' '}
            <Link component={RouterLink} to="/settings/smtp">
              Email (SMTP)
            </Link>
            .
          </Alert>
        )}

        <SettingsSection id="reports-schedule" title="Schedule" description="A summary of the dashboard, sent by itself. It covers the same numbers and insights you see on the Dashboard.">
          <Stack spacing={2.5}>
            <SwitchRow control={control} name="enabled" title="Send the report automatically" description={scheduleOn ? 'Turn this off to stop all automatic reports. You can still send one by hand.' : 'Automatic sending is switched off in Settings → Advanced; you can still send one by hand.'} />
            <Collapse in={enabled && scheduleOn} unmountOnExit>
              <Stack spacing={2.5}>
                <Controller
                  control={control}
                  name="frequency"
                  render={({ field }) => (
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>How often</Typography>
                      <ToggleButtonGroup exclusive size="small" value={field.value} onChange={(_, v) => v && field.onChange(v)} aria-label="How often">
                        <ToggleButton value="daily" sx={{ px: 2.5 }}>Every day</ToggleButton>
                        <ToggleButton value="weekly" sx={{ px: 2.5 }}>Every week</ToggleButton>
                      </ToggleButtonGroup>
                    </Box>
                  )}
                />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  {frequency === 'weekly' && (
                    <Controller control={control} name="weekday" render={({ field }) => (
                      <TextField select label="On" {...field} onChange={(e) => field.onChange(Number(e.target.value))} sx={{ minWidth: 170 }}>
                        {WEEKDAYS.map((d, i) => <MenuItem key={d} value={i}>{d}</MenuItem>)}
                      </TextField>
                    )} />
                  )}
                  <Controller control={control} name="time" render={({ field, fieldState }) => (
                    <TextField type="time" label="At" {...field} error={!!fieldState.error} helperText={fieldState.error?.message ?? `In the site time zone (${info.timeZone})`} slotProps={{ inputLabel: { shrink: true } }} sx={{ minWidth: 200 }} />
                  )} />
                  <Controller control={control} name="days" render={({ field }) => (
                    <TextField select label="Covers" {...field} onChange={(e) => field.onChange(Number(e.target.value))} helperText="Compared with the period before it" sx={{ minWidth: 190 }}>
                      <MenuItem value={7}>Last 7 days</MenuItem>
                      <MenuItem value={30}>Last 30 days</MenuItem>
                      <MenuItem value={90}>Last 90 days</MenuItem>
                    </TextField>
                  )} />
                </Stack>
                {saved.enabled && info.nextRun && !dirty && (
                  <Typography variant="body2" color="text.secondary">
                    Next report: <strong>{formatDateTime(info.nextRun)}</strong>
                  </Typography>
                )}
              </Stack>
            </Collapse>
          </Stack>
        </SettingsSection>

        <SettingsSection id="reports-content" title="What is in it" description="Pick the parts of the dashboard to include.">
          <Stack>
            {SECTIONS.map((s) => (
              <Controller key={s.key} control={control} name={`sections.${s.key}`} render={({ field }) => (
                <FormControlLabel
                  sx={{ alignItems: 'flex-start', m: 0 }}
                  control={<Checkbox checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} sx={{ pt: 0.75 }} />}
                  label={<Box sx={{ pt: 0.75 }}><Typography sx={{ fontWeight: 600 }}>{s.label}</Typography><Typography variant="caption" color="text.secondary">{s.hint}</Typography></Box>}
                />
              )} />
            ))}
          </Stack>
        </SettingsSection>

        {emailOn && (
          <SettingsSection id="reports-email" title="Email" description="Who receives the report by email.">
            <Stack spacing={2.5}>
              <SwitchRow control={control} name="email.enabled" title="Send by email" />
              <Collapse in={emailEnabled} unmountOnExit>
                <Stack spacing={2.5}>
                  <ChipListField control={control} name="email.recipients" label="Send to" placeholder="name@company.com" max={20} check={(v) => (EMAIL.test(v.toLowerCase()) ? undefined : 'Enter a valid email address')} helperText="Type an address and press Enter or comma, or paste several. Up to 20." />
                  <Controller control={control} name="email.subjectPrefix" render={({ field, fieldState }) => (
                    <TextField label="Subject starts with" {...field} error={!!fieldState.error} helperText={fieldState.error?.message ?? 'The period is added after it, e.g. “PrintFast report: last 7 days (15 Dec – 22 Dec)”'} />
                  )} />
                </Stack>
              </Collapse>
            </Stack>
          </SettingsSection>
        )}

        {slackOn && (
          <SettingsSection id="reports-slack" title="Slack" description="Post the report to one or more Slack channels.">
            <Stack spacing={2.5}>
              <SwitchRow control={control} name="slack.enabled" title="Post to Slack" />
              <Collapse in={slackEnabled} unmountOnExit>
                <Stack spacing={2.5}>
                  <Controller control={control} name="slack.mode" render={({ field }) => (
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>How to connect</Typography>
                      <ToggleButtonGroup exclusive size="small" value={field.value} onChange={(_, v) => v && field.onChange(v)} aria-label="How to connect to Slack">
                        <ToggleButton value="bot" sx={{ px: 2 }}>Slack app (pick channels)</ToggleButton>
                        <ToggleButton value="webhook" sx={{ px: 2 }}>Webhook link (one channel)</ToggleButton>
                      </ToggleButtonGroup>
                    </Box>
                  )} />

                  {mode === 'bot' ? (
                    <>
                      <Controller control={control} name="slack.botToken" render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          type="password"
                          autoComplete="off"
                          label="Bot token"
                          placeholder={saved.slack.hasBotToken ? '•••••••• saved. Paste a new one to replace it' : 'xoxb-…'}
                          error={!!fieldState.error}
                          helperText={fieldState.error?.message ?? 'From api.slack.com/apps → your app → OAuth & Permissions. It needs the scopes chat:write, chat:write.public, channels:read and groups:read. Stored encrypted; never shown again.'}
                        />
                      )} />
                      <Box>
                        <Button variant="outlined" color="secondary" onClick={loadChannels} disabled={busy !== null || (!botToken && !saved.slack.hasBotToken)} startIcon={busy === 'channels' ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}>
                          Connect and load channels
                        </Button>
                      </Box>
                      <Controller control={control} name="slack.channels" render={({ field, fieldState }) => {
                        const options = [...new Map([...field.value, ...channelOptions].map((c) => [c.id, c])).values()];
                        return (
                          <Autocomplete
                            multiple
                            options={options}
                            value={field.value}
                            onChange={(_, v) => field.onChange(v.slice(0, 10).map((c) => ({ id: c.id, name: c.name })))}
                            getOptionLabel={(o) => `#${o.name || o.id}`}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            noOptionsText={channelOptions.length ? 'No channel matches' : 'Press “Connect and load channels” first'}
                            renderValue={(vals, getItemProps) => vals.map((c, i) => { const { key, ...p } = getItemProps({ index: i }); return <Chip key={key} label={`#${c.name || c.id}`} size="small" {...p} />; })}
                            renderInput={(params) => <TextField {...params} label="Channels" error={!!fieldState.error} helperText={fieldState.error?.message ?? 'The bot is added to a public channel automatically. For a private channel, invite it with /invite first.'} />}
                          />
                        );
                      }} />
                    </>
                  ) : (
                    <>
                      <Controller control={control} name="slack.webhookUrl" render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          type="password"
                          autoComplete="off"
                          label="Webhook URL"
                          placeholder={saved.slack.hasWebhook ? '•••••••• saved. Paste a new one to replace it' : 'https://hooks.slack.com/services/…'}
                          error={!!fieldState.error}
                          helperText={fieldState.error?.message ?? 'Slack → Apps → Incoming Webhooks → Add to Slack → pick the channel. The link already knows the channel. Stored encrypted.'}
                        />
                      )} />
                      <Box>
                        <Button variant="outlined" color="secondary" onClick={testWebhook} disabled={busy !== null || (!webhookUrl && !saved.slack.hasWebhook)} startIcon={busy === 'webhook' ? <CircularProgress size={16} color="inherit" /> : <SendOutlinedIcon />}>
                          Post a hello message
                        </Button>
                      </Box>
                    </>
                  )}
                  {slackNote && <Alert severity={slackNote.ok ? 'success' : 'error'} sx={{ wordBreak: 'break-word' }}>{slackNote.text}</Alert>}
                </Stack>
              </Collapse>
            </Stack>
          </SettingsSection>
        )}

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' }, flexWrap: 'wrap' }}>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting || !dirty} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Save settings
          </Button>
          {previewOn && (
            <Button variant="outlined" color="secondary" onClick={showPreview} disabled={busy !== null} startIcon={busy === 'preview' ? <CircularProgress size={16} color="inherit" /> : <VisibilityOutlinedIcon />}>
              Preview
            </Button>
          )}
          {sendOn && (
            <>
              <Button variant="outlined" color="secondary" onClick={() => void send('me')} disabled={busy !== null || dirty || !info.smtpReady} startIcon={busy === 'me' ? <CircularProgress size={16} color="inherit" /> : <SendOutlinedIcon />}>
                Email me a test
              </Button>
              <Button variant="outlined" color="secondary" onClick={() => setConfirmAll(true)} disabled={busy !== null || dirty} startIcon={busy === 'all' ? <CircularProgress size={16} color="inherit" /> : <SendOutlinedIcon />}>
                Send now to everyone
              </Button>
            </>
          )}
        </Stack>
        {dirty && sendOn && <Typography variant="caption" color="text.secondary">Save your changes first: “Send” uses the saved settings.</Typography>}
      </Stack>

      <Dialog open={!!preview} onClose={() => setPreview(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ pr: 6 }}>
          Preview
          <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>Subject: {preview?.subject}</Typography>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0, bgcolor: '#eef0f4' }}>
          {/* Sandboxed with no permissions: the HTML is shown, nothing in it can run. */}
          <Box component="iframe" title="Report preview" sandbox="" srcDoc={preview?.html ?? ''} sx={{ border: 0, width: '100%', height: '65vh', display: 'block' }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreview(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={confirmAll}
        title="Send the report now?"
        message={`It goes out right away to ${[emailOn && saved.email.enabled ? `${saved.email.recipients.length} email ${saved.email.recipients.length === 1 ? 'address' : 'addresses'}` : '', slackOn && saved.slack.enabled ? 'Slack' : ''].filter(Boolean).join(' and ') || 'nobody (nothing is switched on)'}.`}
        confirmLabel="Send now"
        onClose={() => setConfirmAll(false)}
        onConfirm={() => send('all')}
      />
    </Box>
  );
}
