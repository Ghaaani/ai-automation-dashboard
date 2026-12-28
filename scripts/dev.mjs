// Starts the four parts of the project together. Ctrl+C stops them all.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { backend, frontend } from './run.mjs';

const parts = [
  ['server', 'php', ['artisan', 'serve', '--port=8000'], backend],
  ['worker 1', 'php', ['artisan', 'queue:work', '--timeout=150', '--sleep=1'], backend],
  ['worker 2', 'php', ['artisan', 'queue:work', '--timeout=150', '--sleep=1'], backend],
  ['clock', 'php', ['artisan', 'schedule:work'], backend],
  ['screens', process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js')], frontend],
];

let stopping = false;
const running = parts.map(([name, command, args, cwd]) => {
  const part = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const show = (text) => { for (const line of String(text).split(/\r?\n/)) if (line.trim()) console.log(`${name.padEnd(9)}| ${line}`); };
  part.stdout.on('data', show);
  part.stderr.on('data', show);
  part.on('error', () => show(`could not start "${command}". Is it installed and on your PATH?`));
  part.on('exit', (code) => { if (!stopping) { show(`stopped with code ${code}. Stopping the rest.`); stop(1); } });
  return part;
});

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const part of running) part.kill();
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
