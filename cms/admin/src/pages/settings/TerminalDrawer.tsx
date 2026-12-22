import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Drawer, IconButton, InputBase, TextField, Tooltip, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import CloseFullscreenIcon from '@mui/icons-material/CloseFullscreen';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import { api, ApiError, errorMessage } from '../../api/client';
import { useFeatures } from '../../features/FeaturesContext';
import { clearUnlock, readUnlock, storeUnlock, UNLOCK_HEADER, type Unlock } from '../../utils/advancedUnlock';

// Server: cms/server/src/routes/terminal.ts (GET /settings/terminal, POST /settings/terminal/exec).
interface Info {
  user: string;
  hostname: string;
  platform: string;
  node: string;
  cwd: string;
  shell: string;
  limits: { commandLength: number; seconds: number; outputBytes: number };
  suggestions: Array<{ group: string; command: string; hint: string }>;
}
interface ExecResult {
  output: string;
  exitCode: number | null;
  cwd: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
}
interface Entry {
  id: number;
  command: string;
  cwd: string;
  result?: ExecResult;
  error?: string;
}

const BG = '#0b1220';
const FG = '#d6e2f0';
const DIM = '#7f8ea3';
const GREEN = '#5ee2a0';
const RED = '#ff7b72';
const AMBER = '#f2c14e';
const HISTORY_KEY = 'pf-terminal-history';
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

const mono = '"JetBrains Mono", "Fira Code", Consolas, "SF Mono", Menlo, monospace';

function loadHistory(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-50) : [];
  } catch {
    return [];
  }
}

/** The directory as a short prompt: /app/server → "server", / → "/". */
const shortDir = (dir: string) => (dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '/');

export default function TerminalDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { on } = useFeatures();
  const [unlock, setUnlock] = useState<Unlock | null>(readUnlock);
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cwd, setCwd] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [value, setValue] = useState('');
  const [running, setRunning] = useState(false);
  const [big, setBig] = useState(false);
  const history = useRef<string[]>(loadHistory());
  const cursor = useRef(-1);
  const nextId = useRef(1);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const headers = useMemo(() => (unlock ? { [UNLOCK_HEADER]: unlock.token } : undefined), [unlock]);

  const lock = useCallback(() => {
    clearUnlock();
    setUnlock(null);
    setInfo(null);
  }, []);

  // Load the session facts (user, folder, suggested commands) once unlocked.
  useEffect(() => {
    if (!open || !headers) return;
    let active = true;
    api
      .get<Info>('/settings/terminal', undefined, headers)
      .then((r) => {
        if (!active) return;
        setInfo(r);
        setCwd((c) => c || r.cwd);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 423) lock();
        else setLoadError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [open, headers, lock]);

  // Lock again when the token runs out.
  useEffect(() => {
    if (!unlock) return;
    const t = setTimeout(lock, Math.max(0, new Date(unlock.expiresAt).getTime() - Date.now()));
    return () => clearTimeout(t);
  }, [unlock, lock]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [entries, running]);

  useEffect(() => {
    if (open && info && !running) setTimeout(() => inputRef.current?.focus(), 60);
  }, [open, info, running]);

  const submitUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setUnlocking(true);
    try {
      const r = await api.post<Unlock>('/features/unlock', { password });
      storeUnlock(r);
      setUnlock(r);
      setPassword('');
    } catch (err) {
      setPwError(errorMessage(err, 'Could not unlock'));
    } finally {
      setUnlocking(false);
    }
  };

  const run = async (raw: string) => {
    const command = raw.trim();
    if (!command || running || !headers) return;
    if (command === 'clear' || command === 'cls') {
      setEntries([]);
      setValue('');
      return;
    }
    history.current = [...history.current.filter((h) => h !== command), command].slice(-50);
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.current));
    cursor.current = -1;
    const id = nextId.current++;
    setEntries((list) => [...list, { id, command, cwd }]);
    setValue('');
    setRunning(true);
    try {
      const result = await api.post<ExecResult>('/settings/terminal/exec', { command, cwd }, headers);
      setCwd(result.cwd);
      setEntries((list) => list.map((en) => (en.id === id ? { ...en, result } : en)));
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) lock();
      setEntries((list) => list.map((en) => (en.id === id ? { ...en, error: errorMessage(err, 'The command could not be run.') } : en)));
    } finally {
      setRunning(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void run(value);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const h = history.current;
      if (!h.length) return;
      cursor.current = cursor.current === -1 ? h.length - 1 : Math.max(0, cursor.current - 1);
      setValue(h[cursor.current]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const h = history.current;
      if (cursor.current === -1) return;
      cursor.current += 1;
      if (cursor.current >= h.length) {
        cursor.current = -1;
        setValue('');
      } else setValue(h[cursor.current]);
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      setEntries([]);
    }
  };

  const groups = useMemo(() => {
    const m = new Map<string, Info['suggestions']>();
    for (const s of info?.suggestions ?? []) m.set(s.group, [...(m.get(s.group) ?? []), s]);
    return [...m];
  }, [info]);
  const suggestionsOn = on('server.terminal.suggestions') && groups.length > 0;
  const prompt = `${info?.user ?? 'user'}@${info?.hostname ?? 'server'}:${shortDir(cwd)}$`;

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        backdrop: { sx: { bgcolor: 'rgba(8, 15, 28, 0.45)' } },
        paper: { sx: { height: big ? '92vh' : '58vh', bgcolor: BG, color: FG, borderTopLeftRadius: 16, borderTopRightRadius: 16, transition: 'height 160ms ease', maxWidth: 1400, mx: 'auto', left: 0, right: 0 } },
      }}
      aria-label="Terminal"
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <Box sx={{ display: 'flex', gap: 0.75, mr: 0.5 }} aria-hidden>
          {[RED, AMBER, GREEN].map((c) => (
            <Box key={c} sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: c, opacity: 0.85 }} />
          ))}
        </Box>
        <Typography sx={{ fontFamily: mono, fontSize: 13, fontWeight: 600 }}>Terminal</Typography>
        {info && <Chip size="small" label={`${info.user}@${info.hostname}`} sx={{ fontFamily: mono, color: DIM, bgcolor: 'rgba(255,255,255,0.06)' }} />}
        <Box sx={{ flex: 1 }} />
        {unlock && (
          <Tooltip title="Lock the terminal again">
            <Button size="small" onClick={lock} sx={{ color: DIM, textTransform: 'none' }}>
              Lock
            </Button>
          </Tooltip>
        )}
        <Tooltip title="Clear (Ctrl+L)">
          <span>
            <IconButton size="small" aria-label="Clear the screen" onClick={() => setEntries([])} disabled={!entries.length} sx={{ color: DIM }}>
              <DeleteSweepOutlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={big ? 'Smaller' : 'Bigger'}>
          <IconButton size="small" aria-label={big ? 'Make the terminal smaller' : 'Make the terminal bigger'} onClick={() => setBig((b) => !b)} sx={{ color: DIM }}>
            {big ? <CloseFullscreenIcon fontSize="small" /> : <OpenInFullIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
        <IconButton size="small" aria-label="Close the terminal" onClick={onClose} sx={{ color: DIM }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>

      {!unlock ? (
        <Box component="form" onSubmit={submitUnlock} sx={{ p: 3, maxWidth: 480 }}>
          <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Enter the advanced password to open the terminal</Typography>
          <Typography variant="body2" sx={{ color: DIM, mb: 2 }}>
            The terminal runs real commands on the server, so it asks for the same password as Settings → Advanced. It stays open for 30 minutes.
          </Typography>
          <TextField
            type="password"
            label="Advanced password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={!!pwError}
            helperText={pwError || ' '}
            autoFocus
            fullWidth
            autoComplete="off"
            sx={{
              '& .MuiOutlinedInput-root, & .MuiOutlinedInput-root.Mui-focused': { bgcolor: 'rgba(255,255,255,0.07)', color: FG },
              '& .MuiOutlinedInput-root input': { color: FG, WebkitTextFillColor: FG },
              '& label, & label.Mui-focused': { color: DIM },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.28)' },
              '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: FG },
              '& .MuiFormHelperText-root': { color: RED },
            }}
          />
          <Button type="submit" variant="contained" disabled={!password || unlocking} startIcon={unlocking ? <CircularProgress size={16} color="inherit" /> : <LockOpenOutlinedIcon />} sx={{ mt: 1 }}>
            Unlock
          </Button>
        </Box>
      ) : (
        <>
          {loadError && (
            <Alert severity="error" sx={{ m: 2 }}>
              {loadError}
            </Alert>
          )}
          <Box
            ref={scroller}
            onClick={() => {
              if (!window.getSelection()?.toString()) inputRef.current?.focus();
            }}
            sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, py: 1.5, fontFamily: mono, fontSize: 13, lineHeight: 1.55 }}
          >
            {info && (
              <Box sx={{ color: DIM, mb: 1.5 }}>
                Commands run inside the CMS container as <strong style={{ color: FG }}>{info.user}</strong>, one at a time, for up to {info.limits.seconds} seconds. Nothing interactive (no vim, no top without -b). Everything you run is logged. Type <code>clear</code> to wipe the screen, ↑ ↓ for history.
              </Box>
            )}
            {entries.map((en) => (
              <Box key={en.id} sx={{ mb: 1.25 }}>
                <Box sx={{ wordBreak: 'break-all' }}>
                  <span style={{ color: GREEN }}>{`${info?.user ?? 'user'}@${info?.hostname ?? 'server'}:${shortDir(en.cwd)}$`}</span> {en.command}
                </Box>
                {en.result?.output && (
                  <Box component="pre" sx={{ m: 0, fontFamily: 'inherit', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: FG }}>
                    {en.result.output.replace(ANSI, '')}
                  </Box>
                )}
                {en.result && (en.result.timedOut || en.result.truncated || (en.result.exitCode !== 0 && en.result.exitCode !== null)) && (
                  <Box sx={{ color: en.result.timedOut || en.result.truncated ? AMBER : RED }}>
                    {en.result.timedOut
                      ? `Stopped: it ran longer than ${info?.limits.seconds ?? 30} seconds.`
                      : en.result.truncated
                        ? 'Stopped: the output was too long.'
                        : `exit code ${en.result.exitCode}`}
                  </Box>
                )}
                {en.result && en.result.exitCode === null && !en.result.timedOut && !en.result.truncated && <Box sx={{ color: DIM }}>(the shell exited)</Box>}
                {en.error && <Box sx={{ color: RED }}>{en.error}</Box>}
                {!en.result && !en.error && running && <Box sx={{ color: DIM }}>running…</Box>}
              </Box>
            ))}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <span style={{ color: GREEN, whiteSpace: 'nowrap' }}>{prompt}</span>
              <InputBase
                inputRef={inputRef}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={running || !info}
                autoFocus
                fullWidth
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                placeholder={running ? 'Running…' : info ? 'Type a command and press Enter' : 'Connecting…'}
                inputProps={{ 'aria-label': 'Terminal command', maxLength: info?.limits.commandLength ?? 2000 }}
                sx={{ color: FG, fontFamily: mono, fontSize: 13, '& input::placeholder': { color: DIM, opacity: 1 } }}
              />
              {running && <CircularProgress size={14} sx={{ color: DIM }} />}
            </Box>
          </Box>

          {suggestionsOn && (
            <Box sx={{ borderTop: '1px solid rgba(255,255,255,0.08)', px: 2, py: 1, display: 'flex', gap: 2, overflowX: 'auto', alignItems: 'center' }} aria-label="Suggested commands">
              <Typography variant="caption" sx={{ color: DIM, whiteSpace: 'nowrap' }}>
                Try:
              </Typography>
              {groups.map(([group, list]) => (
                <Box key={group} sx={{ display: 'flex', gap: 0.75, alignItems: 'center', flexShrink: 0 }}>
                  <Typography variant="caption" sx={{ color: DIM, textTransform: 'uppercase', letterSpacing: '0.08em', fontSize: 10 }}>
                    {group}
                  </Typography>
                  {list.map((s) => (
                    <Tooltip key={s.command} title={s.hint} placement="top">
                      <span>
                        <Chip
                          size="small"
                          clickable
                          disabled={running}
                          label={s.command.length > 34 ? `${s.command.slice(0, 33)}…` : s.command}
                          onClick={() => void run(s.command)}
                          sx={{ fontFamily: mono, fontSize: 12, color: FG, bgcolor: 'rgba(255,255,255,0.08)', '&:hover': { bgcolor: 'rgba(255,255,255,0.16)' }, '&.Mui-disabled': { opacity: 0.4 } }}
                        />
                      </span>
                    </Tooltip>
                  ))}
                </Box>
              ))}
            </Box>
          )}
        </>
      )}
    </Drawer>
  );
}
