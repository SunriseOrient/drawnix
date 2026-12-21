import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const npx = isWindows ? 'npx.cmd' : 'npx';
const children = [];
let shuttingDown = false;

const shutdown = (exitCode = 0) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
  process.exitCode = exitCode;
};

const start = (label, args, cwd) => {
  const child = spawn(npx, args, {
    cwd,
    stdio: 'inherit',
    shell: isWindows,
    env: process.env,
  });
  children.push(child);
  child.on('exit', (code) => {
    if (!shuttingDown && code !== 0 && code !== null) {
      console.error(`[${label}] exited with code ${code}`);
      shutdown(code);
    }
  });
  return child;
};

start('api', ['tsx', 'watch', 'src/server.ts'], path.join(root, 'apps/api'));
start(
  'web',
  ['vite', '--config', 'apps/web/vite.cloud.config.ts', '--host', '0.0.0.0'],
  root
);

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
