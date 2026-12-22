import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';

// ---------------------------------------------------------------------------
// Settings → Server → Terminal. Runs ONE command at a time as the CMS process itself, inside the
// CMS container (not on the VPS host). The route guards who may call it (owner, advanced
// password, feature switch, no API tokens); this file only runs a command safely enough:
//   · no stdin (nothing interactive can hang), a hard time limit and an output cap,
//   · a short allow-list of environment variables, so `env` does not print the app's secrets,
//   · the working directory is carried between calls by the client, never trusted blindly.
// It is NOT a sandbox: the command runs with the app's own permissions and can read its files.
// ---------------------------------------------------------------------------

export const MAX_COMMAND_LENGTH = 2000;
export const TIME_LIMIT_MS = 30_000;
export const OUTPUT_LIMIT = 200_000;

export interface RunResult {
  output: string;
  /** null when the command was killed or never reported (e.g. it called `exit`). */
  exitCode: number | null;
  cwd: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
}

const ENV_ALLOW = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TZ', 'NODE_ENV', 'SHELL', 'HOSTNAME'];

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { TERM: 'dumb', NO_COLOR: '1' };
  for (const k of ENV_ALLOW) if (process.env[k] !== undefined) env[k] = process.env[k];
  if (process.platform === 'win32') for (const k of ['SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP']) if (process.env[k] !== undefined) env[k] = process.env[k];
  return env;
}

export type ShellKind = 'sh' | 'cmd';
export const defaultShell = (): ShellKind => (process.platform === 'win32' ? 'cmd' : 'sh');

/** The directory a new session starts in: where the app lives. */
export const startDirectory = () => process.cwd();

/** An existing absolute directory, or the start directory. */
export function safeDirectory(dir: unknown): string {
  if (typeof dir === 'string' && dir && !dir.includes('\0') && dir.length < 1024) {
    try {
      if (fs.statSync(dir).isDirectory()) return dir;
    } catch {
      /* fall through */
    }
  }
  return startDirectory();
}

export function runCommand(command: string, cwdIn: unknown, shell: ShellKind = defaultShell()): Promise<RunResult> {
  const cwd = safeDirectory(cwdIn);
  // A fresh marker per call, so output can't fake the "where am I now" line.
  const marker = `__PF_${crypto.randomBytes(8).toString('hex')}__`;
  const started = Date.now();

  const script =
    shell === 'sh'
      ? `exec 2>&1\n${command}\n__pf_rc=$?\nprintf '\\n${marker} %s %s\\n' "$__pf_rc" "$PWD"\n`
      : `${command} 2>&1 & echo. & echo ${marker} %errorlevel% %cd%`;
  const [file, args] = shell === 'sh' ? [process.platform === 'win32' ? 'sh' : '/bin/sh', ['-c', script]] : ['cmd.exe', ['/d', '/s', '/c', script]];

  return new Promise((resolve) => {
    let out = '';
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const child = spawn(file, args, {
      cwd,
      env: cleanEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own process group on Linux, so the time limit can stop everything the command started.
      detached: process.platform !== 'win32',
      windowsHide: true,
    });

    const kill = () => {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, TIME_LIMIT_MS);

    const take = (chunk: Buffer) => {
      if (truncated) return;
      out += chunk.toString('utf8');
      if (out.length > OUTPUT_LIMIT) {
        out = out.slice(0, OUTPUT_LIMIT);
        truncated = true;
        kill();
      }
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let exitCode: number | null = code;
      let newCwd = cwd;
      const at = out.lastIndexOf(marker);
      if (at !== -1) {
        const tail = out.slice(at + marker.length).trim();
        out = out.slice(0, at).replace(/\n$/, '');
        const m = /^(-?\d+)\s+([\s\S]+)$/.exec(tail);
        if (m) {
          exitCode = Number(m[1]);
          newCwd = safeDirectory(m[2].trim());
        }
      }
      resolve({ output: out, exitCode: timedOut || truncated ? null : exitCode, cwd: newCwd, durationMs: Date.now() - started, timedOut, truncated });
    };
    child.on('error', (err) => {
      out += `\n${err.message}`;
      finish(127);
    });
    child.on('close', (code) => finish(code));
  });
}

export interface Suggestion {
  group: string;
  command: string;
  hint: string;
}

/** One-tap commands for the drawer. They only read; the container image is Alpine (BusyBox), so no GNU-only flags. */
export function suggestions(shell: ShellKind = defaultShell()): Suggestion[] {
  if (shell === 'cmd') {
    return [
      { group: 'System', command: 'whoami', hint: 'Which user the app runs as' },
      { group: 'System', command: 'ver', hint: 'Operating system version' },
      { group: 'Files', command: 'dir', hint: 'List the current folder' },
      { group: 'App', command: 'node -v', hint: 'Node.js version' },
    ];
  }
  return [
    { group: 'System', command: 'uptime', hint: 'How long the server has been up, and its load' },
    { group: 'System', command: 'df -h', hint: 'Disk space per volume' },
    { group: 'System', command: 'free -m', hint: 'Memory in MB' },
    { group: 'System', command: 'whoami && uname -a', hint: 'The user the app runs as, and the kernel' },
    { group: 'System', command: 'date', hint: 'The server’s clock' },
    { group: 'Processes', command: 'ps', hint: 'Processes in this container' },
    { group: 'Processes', command: 'top -b -n 1 | head -15', hint: 'The busiest processes right now' },
    { group: 'Files', command: 'ls -la', hint: 'List the current folder' },
    { group: 'Files', command: 'du -sh /app/uploads', hint: 'How much space uploaded files take' },
    { group: 'Files', command: 'ls -lh /app/uploads | tail -n 15', hint: 'The latest uploads' },
    { group: 'App', command: 'node -v && npm -v', hint: 'Node.js and npm versions' },
    { group: 'App', command: 'wget -qO- http://127.0.0.1:9004/api/cms/health', hint: 'The CMS health check' },
    { group: 'Network', command: 'cat /etc/resolv.conf', hint: 'DNS servers the container uses' },
    { group: 'Network', command: 'netstat -tln', hint: 'Ports listening in this container' },
  ];
}

export function terminalInfo() {
  let user = 'unknown';
  try {
    user = os.userInfo().username;
  } catch {
    /* some containers have no passwd entry */
  }
  return {
    user,
    hostname: os.hostname(),
    platform: process.platform,
    node: process.version,
    cwd: startDirectory(),
    shell: defaultShell(),
    limits: { commandLength: MAX_COMMAND_LENGTH, seconds: TIME_LIMIT_MS / 1000, outputBytes: OUTPUT_LIMIT },
  };
}
