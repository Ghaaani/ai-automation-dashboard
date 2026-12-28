import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const backend = fileURLToPath(new URL('../backend', import.meta.url));
export const frontend = fileURLToPath(new URL('../frontend', import.meta.url));

/** Runs one command and shows what it prints. The commands are fixed texts from this folder, never input. */
export function run(command, cwd, env = {}) {
  console.log(`\n> ${command}`);
  // composer and npm are .bat and .cmd files on Windows, and those only start through a shell.
  return spawnSync(command, { cwd, stdio: 'inherit', shell: true, env: { ...process.env, ...env } }).status === 0;
}

export function must(command, cwd, hint) {
  if (run(command, cwd)) return;
  console.error(`\n"${command}" did not work.${hint ? ` ${hint}` : ''}`);
  process.exit(1);
}
