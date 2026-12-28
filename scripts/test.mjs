// Everything the checks on GitHub do, on your own computer.
import { backend, frontend, run } from './run.mjs';

const results = [
  ['API tests', run('php artisan test', backend)],
  ['API code style', run('php vendor/bin/pint --test', backend)],
  ['Screen tests', run('npm test', frontend)],
  ['Screen code check', run('npm run lint', frontend)],
  ['Types and build', run('npm run build', frontend)],
];
console.log(`\n${results.map(([name, ok]) => `${ok ? 'ok    ' : 'FAILED'} ${name}`).join('\n')}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
