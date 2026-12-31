// Runs Vitest from this folder with an upper-case drive letter. On Windows a shell opened as `d:\...` makes Vitest
// load its runner twice (once per drive-letter spelling) and every suite fails with "reading 'config'".
import { spawn } from 'node:child_process';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '..').replace(/^[a-z]:/, (d) => d.toUpperCase());
const child = spawn(
  process.execPath,
  [path.join(dir, 'node_modules', 'vitest', 'vitest.mjs'), ...process.argv.slice(2)],
  {
    cwd: dir,
    stdio: 'inherit',
  },
);
child.on('exit', (code) => process.exit(code ?? 1));
