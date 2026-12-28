// Gets the project ready on your own computer. Safe to run again.
//   npm run setup               uses the database from backend/.env (MySQL to begin with)
//   npm run setup -- --sqlite   uses one file as the database, nothing to install
//   npm run setup -- --sample   also adds a sample account with some runs
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backend, frontend, must } from './run.mjs';

const wants = (name) => process.argv.includes(`--${name}`);
const file = join(backend, '.env');
if (!existsSync(file)) copyFileSync(join(backend, '.env.example'), file);

let env = readFileSync(file, 'utf8');
if (wants('sqlite')) {
  env = env.replace(/^DB_CONNECTION=.*$/m, 'DB_CONNECTION=sqlite').replace(/^(DB_(HOST|PORT|DATABASE|USERNAME|PASSWORD)=.*)$/gm, '# $1');
  writeFileSync(file, env);
}
if (/^DB_CONNECTION=sqlite/m.test(env)) {
  const database = join(backend, 'database', 'database.sqlite');
  if (!existsSync(database)) writeFileSync(database, '');
}

must('composer install', backend, 'Is Composer installed? https://getcomposer.org/download');
if (/^APP_KEY=\s*$/m.test(env)) must('php artisan key:generate', backend);
must('php artisan migrate --force', backend, 'Is MySQL running, does the database from backend/.env exist, and are its name and password right?');
if (wants('sample')) must('php artisan db:seed', backend);
must('npm install', frontend);
console.log('\nReady. Start everything with "npm run dev" and open http://localhost:5173');
