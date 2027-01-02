import fs from 'node:fs';
import path from 'node:path';

/**
 * Per-process, append-only logger shared by page objects, fixtures and the `step()` helper.
 * One file per worker (`logs/<session>-pid<pid>.log`), shared across the worker's tests; use
 * `QA_LOG_SESSION` (set by global setup) so every worker in a run writes into the same folder tag.
 * Logging never throws: stream errors are swallowed so a test never fails because of logging.
 */
const LOGS_DIR = path.resolve(__dirname, '../../logs');

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function timestamp(d = new Date()): string {
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
  );
}

function defaultSession(d = new Date()): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

class Logger {
  private readonly stream: fs.WriteStream;
  readonly filePath: string;

  constructor() {
    ensureDir(LOGS_DIR);
    const session = process.env.QA_LOG_SESSION ?? defaultSession();
    this.filePath = path.join(LOGS_DIR, `${session}-pid${process.pid}.log`);
    this.stream = fs.createWriteStream(this.filePath, { flags: 'a' });
    this.stream.on('error', () => {
      /* logging must never fail a test */
    });
  }

  log(level: LogLevel, message: string): void {
    const line = `${timestamp()} ${level.padEnd(5)} ${message}`;
    try {
      this.stream.write(line + '\n');
    } catch {
      /* ignore */
    }
    const sink = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
    sink(line);
  }

  info(message: string): void {
    this.log('INFO', message);
  }

  warn(message: string): void {
    this.log('WARN', message);
  }

  error(message: string): void {
    this.log('ERROR', message);
  }
}

let singleton: Logger | undefined;

/** Returns the worker's logger (lazy-initialised). */
export function logger(): Logger {
  if (!singleton) singleton = new Logger();
  return singleton;
}
