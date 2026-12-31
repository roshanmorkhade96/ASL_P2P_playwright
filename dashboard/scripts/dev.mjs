// `npm run dashboard:dev`: API server with --watch on DASHBOARD_PORT (4317) + Vite dev server on 5173.
import { spawn } from 'node:child_process';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '..');
const children = [
  spawn(process.execPath, ['--watch', 'server/index.ts'], {
    cwd: dir,
    stdio: 'inherit',
    env: { ...process.env, DASHBOARD_NO_STATIC: '1' },
  }),
  spawn(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js')], { cwd: dir, stdio: 'inherit' }),
];

const stop = (code = 0) => {
  for (const c of children) if (c.exitCode === null) c.kill();
  process.exit(code);
};
for (const c of children) c.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
