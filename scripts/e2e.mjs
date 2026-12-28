// Starts the real API with four real queue workers and uses it from the outside, like a browser and
// like n8n would. OpenAI, n8n and the web are small stand-in servers from this file, so nothing here
// costs money or leaves your computer.
//   node scripts/e2e.mjs                    with a new SQLite file
//   E2E_DB=mysql DB_DATABASE=… DB_USERNAME=… DB_PASSWORD=… node scripts/e2e.mjs
// The database is emptied first. Never point it at one you want to keep: its name must contain "test".
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backend, frontend } from './run.mjs';

const PORT = Number(process.env.E2E_PORT ?? 8123);
const API = `http://127.0.0.1:${PORT}/api/v1`;
const seen = { ai: [], n8n: [], web: 0 };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const read = async (request) => { let text = ''; for await (const part of request) text += part; return text; };
const sign = (secret, time, body) => `sha256=${createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')}`;

// --- Stand-ins --------------------------------------------------------------------------------------
const openai = createServer(async (request, response) => {
  const body = JSON.parse(await read(request));
  seen.ai.push({ path: request.url, key: request.headers.authorization, body });
  const text = body.text ? JSON.stringify({ topic: 'delivery', priority: 'normal', summary: 'A parcel is late.' }) : 'This is the stand-in: ça marche ✓ and nothing was paid.';
  const answer = { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }], usage: { input_tokens: 40, output_tokens: 12 } };
  if (request.headers.authorization !== 'Bearer sk-stand-in-key-for-tests-0001') return response.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":{"code":"invalid_api_key"}}');
  if (!body.stream) return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (event) => response.write(`event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`);
  for (const word of text.split(/(?<= )/)) { send({ type: 'response.output_text.delta', delta: word }); await sleep(60); }
  send({ type: 'response.completed', response: answer });
  response.end();
});
const n8n = createServer(async (request, response) => {
  const body = await read(request);
  seen.n8n.push({ headers: request.headers, body });
  // Busy the first time, to see the next try.
  if (seen.n8n.length === 1) return response.writeHead(503).end('busy');
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ stored: true }));
});
const web = createServer((request, response) => {
  seen.web++;
  if (request.url.startsWith('/slow')) return setTimeout(() => response.end('{"ok":true}'), 1500);
  if (request.url.startsWith('/big')) { response.writeHead(200); const piece = 'x'.repeat(65536); for (let i = 0; i < 200; i++) response.write(piece); return response.end(); }
  if (request.url.startsWith('/away')) return response.writeHead(302, { Location: 'http://127.0.0.1:9104/secret' }).end();
  if (request.url.startsWith('/bad')) return response.writeHead(404).end('no');
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ name: 'laravel', stars: 80000 }));
});
await Promise.all([[openai, 9101], [n8n, 9102], [web, 9103]].map(([server, port]) => new Promise((done) => server.listen(port, '127.0.0.1', done))));

// --- The real thing ---------------------------------------------------------------------------------
const mysql = process.env.E2E_DB === 'mysql';
if (mysql && !/test/.test(process.env.DB_DATABASE ?? '')) { console.error('DB_DATABASE must contain "test".'); process.exit(1); }
const file = join(mkdtempSync(join(tmpdir(), 'aad-')), 'test.sqlite');
if (!mysql) writeFileSync(file, '');
const env = {
  ...process.env, APP_ENV: 'local', APP_DEBUG: 'false', APP_KEY: `base64:${Buffer.alloc(32, 7).toString('base64')}`, APP_URL: `http://127.0.0.1:${PORT}`,
  DB_CONNECTION: mysql ? 'mysql' : 'sqlite', ...(mysql ? {} : { DB_DATABASE: file }), QUEUE_CONNECTION: 'database', CACHE_STORE: 'database', SESSION_DRIVER: 'array',
  AI_MODE: 'auto', OPENAI_API_KEY: '', OPENAI_BASE_URL: 'http://127.0.0.1:9101/v1', AI_DEMO_WORD_DELAY_MS: '5', RUNS_MAX_ACTIVE: '5', RUNS_PER_MINUTE: '500',
  OUTBOUND_ALLOW_PRIVATE: '127.0.0.1:9102,127.0.0.1:9103', BCRYPT_ROUNDS: '4', LOG_CHANNEL: 'stderr', PHP_CLI_SERVER_WORKERS: '4',
};
const php = (...args) => spawn('php', ['artisan', ...args], { cwd: backend, env, stdio: ['ignore', 'pipe', 'pipe'] });
if (spawnSync('php', ['artisan', 'migrate:fresh', '--force'], { cwd: backend, env, stdio: 'inherit' }).status !== 0) process.exit(1);
const parts = [php('serve', `--port=${PORT}`, '--host=127.0.0.1', '--no-reload'), ...Array.from({ length: 4 }, () => php('queue:work', '--sleep=0.2', '--timeout=150'))];
let output = '';
for (const part of parts) for (const stream of [part.stdout, part.stderr]) stream.on('data', (text) => { output += text; });

let token = null;
async function call(method, path, body, headers = {}) {
  const response = await fetch(API + path, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const until = async (what, test, limit = 20_000) => { for (const end = Date.now() + limit; Date.now() < end; await sleep(250)) { const value = await test().catch(() => null); if (value) return value; } throw new Error(`waited too long for ${what}`); };
const over = (id) => until(`run ${id}`, async () => { const { body } = await call('GET', `/runs/${id}`); return ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(body.data.status) && body.data; });
const node = (id, type, config, y = 0) => ({ id, type, label: id, position: { x: 0, y }, config });
const line = (source, target, branch = null) => ({ id: `${source}-${target}`, source, target, branch });
const make = async (name, nodes, edges) => { const r = await call('POST', '/workflows', { name, graph: { nodes, edges } }); if (r.status !== 201 || r.body.issues?.some((i) => i.level === 'error')) throw new Error(JSON.stringify(r.body)); return r.body.data.id; };
const start = async (id, input = {}, key = randomUUID()) => call('POST', `/workflows/${id}/runs`, { input }, { 'Idempotency-Key': key });
const step = (run, id) => run.steps.find((s) => s.node_id === id);

let failed = 0;
async function check(name, test) {
  const began = Date.now();
  try { await test(); console.log(`ok     ${name} (${Date.now() - began} ms)`); } catch (error) { failed++; console.log(`FAILED ${name}\n       ${error.message}`); }
}
const same = (got, wanted, what) => { if (JSON.stringify(got) !== JSON.stringify(wanted)) throw new Error(`${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(wanted)}`); };

try {
  await until('the API', async () => (await fetch(`${API}/meta`)).ok);

  await check('an account can be made and used', async () => {
    const r = await call('POST', '/auth/register', { name: 'Test', email: 'test@example.com', password: 'a long enough one' });
    same(r.status, 201, 'status');
    token = r.body.token;
    same((await call('GET', '/me')).status, 200, 'signed in');
  });

  await check('branches run side by side on several workers', async () => {
    const slow = (id, y) => node(id, 'http', { method: 'GET', url: 'http://127.0.0.1:9103/slow', fields: [], headers: [], retries: 0 }, y);
    const id = await make('Side by side', [node('start', 'start', { fields: [] }), slow('a', 0), slow('b', 100), slow('c', 200), node('end', 'result', { fields: [{ name: 'a', value: '{{a.status}}' }] })],
      [line('start', 'a'), line('start', 'b'), line('start', 'c'), line('a', 'end'), line('b', 'end'), line('c', 'end')]);
    const run = await over((await start(id)).body.data.id);
    same(run.status, 'succeeded', 'status');
    if (run.duration_ms > 3900) throw new Error(`three waits of 1.5 s took ${run.duration_ms} ms, so they did not overlap`);
  });

  await check('20 starts with the same key make one run', async () => {
    const id = await make('Once', [node('start', 'start', { fields: [] }), node('w', 'wait', { seconds: 1 }), node('end', 'result', { fields: [{ name: 'ok', value: 'yes' }] })], [line('start', 'w'), line('w', 'end')]);
    const key = randomUUID();
    const answers = await Promise.all(Array.from({ length: 20 }, () => start(id, {}, key)));
    same(answers.filter((a) => a.status >= 400).map((a) => a.body.message), [], 'refused');
    same(new Set(answers.map((a) => a.body.data.id)).size, 1, 'runs');
    await over(answers[0].body.data.id);
  });

  await check('only 5 of 9 starts at once go through', async () => {
    const id = await make('Many', [node('start', 'start', { fields: [] }), node('w', 'wait', { seconds: 3 }), node('end', 'result', { fields: [{ name: 'ok', value: 'yes' }] })], [line('start', 'w'), line('w', 'end')]);
    const answers = await Promise.all(Array.from({ length: 9 }, () => start(id)));
    same(answers.filter((a) => a.status < 300).length, 5, 'started');
    same(answers.filter((a) => a.status === 429).length, 4, 'refused');
    for (const a of answers.filter((x) => x.status < 300)) same((await over(a.body.data.id)).status, 'succeeded', 'status');
  });

  await check('a run can be stopped while a step works, and its late answer changes nothing', async () => {
    const id = await make('Stop', [node('start', 'start', { fields: [] }), node('a', 'http', { method: 'GET', url: 'http://127.0.0.1:9103/slow', fields: [], headers: [], retries: 0 }), node('end', 'result', { fields: [{ name: 'ok', value: 'yes' }] })], [line('start', 'a'), line('a', 'end')]);
    const run = (await start(id)).body.data.id;
    await until('the step', async () => step((await call('GET', `/runs/${run}`)).body.data, 'a').status === 'running');
    same((await call('POST', `/runs/${run}/cancel`)).status, 200, 'cancel');
    await sleep(2000);
    const after = (await call('GET', `/runs/${run}`)).body.data;
    same([after.status, step(after, 'a').status, step(after, 'end').status], ['cancelled', 'cancelled', 'cancelled'], 'states');
  });

  await check('a failed run goes on from the step that failed', async () => {
    const id = await make('Fail', [node('start', 'start', { fields: [] }), node('a', 'http', { method: 'GET', url: 'http://127.0.0.1:9103/ok', fields: [], headers: [], retries: 0 }), node('b', 'http', { method: 'GET', url: 'http://127.0.0.1:9103/bad', fields: [], headers: [], retries: 0 }), node('end', 'result', { fields: [{ name: 'ok', value: 'yes' }] })], [line('start', 'a'), line('a', 'b'), line('b', 'end')]);
    const first = await over((await start(id)).body.data.id);
    same([first.status, first.error_node], ['failed', 'b'], 'first');
    const calls = seen.web;
    const again = await over((await call('POST', `/runs/${first.id}/retry`, { from: 'failed' }, { 'Idempotency-Key': randomUUID() })).body.data.id);
    same([step(again, 'a').reused, seen.web - calls], [true, 1], 'only b was called again');
  });

  await check('private addresses, redirects and huge answers are stopped', async () => {
    const fetchOf = async (url) => { const id = await make('Out', [node('start', 'start', { fields: [] }), node('a', 'http', { method: 'GET', url, fields: [], headers: [], retries: 0 }), node('end', 'result', { fields: [{ name: 'ok', value: 'yes' }] })], [line('start', 'a'), line('a', 'end')]); const r = await start(id); return over(r.body.data.id); };
    for (const url of ['http://127.0.0.1:9104/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://127.0.0.1:9103/away', 'http://127.0.0.1:9103/big']) {
      const run = await fetchOf(url);
      same(run.status, 'failed', url);
      console.log(`         ${url}: ${run.error}`);
    }
  });

  await check('n8n gets a signed message, once more after a busy moment, with the same delivery id', async () => {
    const made = await call('POST', '/connections', { name: 'n8n', url: 'http://127.0.0.1:9102/webhook/x' });
    same(made.status, 201, 'connection');
    const id = await make('To n8n', [node('start', 'start', { fields: [{ name: 'who', type: 'text', required: true }] }), node('a', 'n8n', { connection_id: made.body.data.id, fields: [{ name: 'name', value: '{{start.who}}' }], retries: 2 }), node('end', 'result', { fields: [{ name: 'stored', value: '{{a.body.stored}}' }] })], [line('start', 'a'), line('a', 'end')]);
    const run = await over((await start(id, { who: 'Salma "é" ✓' })).body.data.id);
    same([run.status, step(run, 'a').attempt], ['succeeded', 2], 'run');
    const [one, two] = seen.n8n;
    same(one.headers['x-delivery-id'], two.headers['x-delivery-id'], 'delivery id');
    same(two.headers['x-signature'], sign(made.body.data.secret, two.headers['x-timestamp'], two.body), 'signature');
    same(JSON.parse(two.body), { name: 'Salma "é" ✓' }, 'body');
  });

  await check('a signed webhook starts one run, a repeat or a wrong signature none', async () => {
    const id = await make('Hook', [node('start', 'start', { fields: [{ name: 'message', type: 'text', required: true }] }), node('end', 'result', { fields: [{ name: 'got', value: '{{start.message}}' }] })], [line('start', 'end')]);
    const hook = (await call('POST', `/workflows/${id}/hook`)).body.data;
    const body = JSON.stringify({ message: 'bonjour ✓' });
    const delivery = randomUUID();
    const post = (time, signature) => fetch(hook.url, { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Timestamp': time, 'X-Signature': signature, 'X-Delivery-Id': delivery } });
    const now = String(Math.floor(Date.now() / 1000));
    const answers = await Promise.all(Array.from({ length: 6 }, () => post(now, sign(hook.secret, now, body))));
    const runs = await Promise.all(answers.map(async (a) => (await a.json()).data?.run_id));
    same([new Set(runs).size, answers.filter((a) => a.status === 202).length], [1, 1], 'runs');
    same((await post(now, sign('wrong', now, body))).status, 401, 'wrong secret');
    const old = String(Number(now) - 900);
    same((await post(old, sign(hook.secret, old, body))).status, 401, 'old message');
    same((await over(runs[0])).output.got, 'bonjour ✓', 'result');
  });

  await check('without a key the demo answers, and OpenAI is not called', async () => {
    const chat = (await call('POST', '/chats', {})).body.data.id;
    const response = await fetch(`${API}/chats/${chat}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{"content":"Hello"}' });
    const text = await response.text();
    if (!text.includes('event: done') || !text.includes('Demo')) throw new Error(text.slice(0, 300));
    same(seen.ai.length, 0, 'calls to OpenAI');
  });

  await check('with a key the chat streams word by word, and tokens are counted', async () => {
    same((await call('PUT', '/ai-key', { key: 'sk-stand-in-key-for-tests-0001' })).status, 200, 'key');
    const chat = (await call('POST', '/chats', { system: 'Be short.' })).body.data.id;
    const response = await fetch(`${API}/chats/${chat}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{"content":"Hello"}' });
    const times = [];
    let text = '';
    for await (const part of response.body.pipeThrough(new TextDecoderStream())) { text += part; times.push(Date.now()); }
    if (!text.includes('✓') || times.at(-1) - times[0] < 300) throw new Error(`arrived in one piece: ${times.at(-1) - times[0]} ms, ${text.slice(0, 200)}`);
    same([seen.ai[0].path, seen.ai[0].body.store, seen.ai[0].body.instructions], ['/v1/responses', false, 'Be short.'], 'request');
    same((await call('GET', '/usage?days=7')).body.data.models.find((m) => m.provider === 'openai')?.input_tokens, 40, 'tokens');
  });

  await check('an AI step asks for fields and the next step uses them', async () => {
    const id = await make('Sort', [node('start', 'start', { fields: [{ name: 'message', type: 'text', required: true }] }), node('sort', 'ai', { prompt: 'Sort: {{start.message}}', system: '', answer: 'fields', fields: [{ name: 'topic', type: 'choice', options: ['delivery', 'other'] }, { name: 'priority', type: 'choice', options: ['urgent', 'normal'] }, { name: 'summary', type: 'text' }], max_tokens: 200, retries: 0 }), node('q', 'condition', { left: '{{sort.topic}}', operator: 'equals', right: 'delivery' }), node('yes', 'text', { text: 'yes: {{sort.summary}}' }), node('no', 'text', { text: 'no' }), node('end', 'result', { fields: [{ name: 'said', value: '{{yes.text}}{{no.text}}' }] })],
      [line('start', 'sort'), line('sort', 'q'), line('q', 'yes', 'yes'), line('q', 'no', 'no'), line('yes', 'end'), line('no', 'end')]);
    const run = await over((await start(id, { message: 'Where is it?' })).body.data.id);
    same([run.status, run.output?.said, step(run, 'no').status], ['succeeded', 'yes: A parcel is late.', 'skipped'], run.error ?? 'run');
    same(seen.ai.at(-1).body.text.format.strict, true, 'strict fields');
  });

  await check('one person cannot see the runs of another', async () => {
    const mine = (await call('GET', '/runs')).body.data[0].id;
    const own = token;
    token = (await call('POST', '/auth/register', { name: 'Other', email: 'other@example.com', password: 'a long enough one' })).body.token;
    same([(await call('GET', `/runs/${mine}`)).status, (await call('POST', `/runs/${mine}/cancel`)).status, (await call('GET', '/runs')).body.data.length], [404, 404, 0], 'answers');
    token = own;
  });

  await check('the real screens work with the real API', async () => {
    const test = spawn(process.execPath, [join('node_modules', 'vitest', 'vitest.mjs'), 'run', 'src/app/live.test.tsx'], { cwd: frontend, env: { ...process.env, VITE_API_URL: `http://127.0.0.1:${PORT}`, DEBUG_PRINT_LIMIT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const stream of [test.stdout, test.stderr]) stream.on('data', (part) => { text += part; });
    const code = await new Promise((done) => test.on('exit', done));
    if (code !== 0) throw new Error(text.split('\n').filter((l) => !/act\(/.test(l)).slice(-60).join('\n'));
  });
} catch (error) {
  failed++;
  console.log(`FAILED ${error.message}`);
} finally {
  for (const part of parts) part.kill();
  for (const server of [openai, n8n, web]) { server.closeAllConnections(); server.close(); }
}

const errors = output.split('\n').filter((l) => /\.ERROR|\.CRITICAL|\bFAIL\b/.test(l));
if (errors.length) { failed++; console.log(`FAILED the log has ${errors.length} errors:\n${errors.slice(0, 5).map((l) => l.slice(0, 500)).join('\n')}`); }
console.log(failed ? `\n${failed} failed` : `\nAll fine, on ${mysql ? 'MySQL' : 'SQLite'}`);
process.exit(failed ? 1 : 0);
