// Writes graphs.json and runs.json from short notation. Run: node contract/build.mjs
// Both the PHP and the TypeScript tests read the results, so the two sides cannot drift apart.
import { writeFileSync } from 'node:fs';

const n = (id, type, config = {}, label = '') => ({ id, type, label, position: { x: 0, y: 0 }, config });
const line = (text) => text.split(' ').filter(Boolean).map((part) => {
  const [from, target] = part.split('>');
  const [source, branch] = from.split(':');
  return { id: part, source, target, branch: branch ?? null };
});
const g = (nodes, lines) => ({ nodes, edges: line(lines) });

const start = n('start', 'start', { fields: [{ name: 'message', type: 'text', required: true }, { name: 'amount', type: 'number', required: false }] });
const text = (id, body = 'Hello {{start.message}}') => n(id, 'text', { text: body });
const result = (id = 'result', value = '{{start.message}}', name = 'answer') => n(id, 'result', { fields: [{ name, value }] });
const yes = (id = 'check', left = '{{start.message}}', operator = 'contains', right = 'refund') => n(id, 'condition', { left, operator, right });
const ai = (id = 'ask', config = {}) => n(id, 'ai', { prompt: 'Answer: {{start.message}}', ...config });
const http = (id = 'call', config = {}) => n(id, 'http', { method: 'GET', url: 'https://api.example.com/orders/{{start.message}}', ...config });

const owned = { prompts: { 7: [1, 2] }, connections: [3] };
const graphs = [
  { name: 'a small workflow that is ready', graph: g([start, text('write'), result('result', '{{write.text}}')], 'start>write write>result'), codes: [] },
  { name: 'both exits of a question are used', graph: g([start, yes(), text('a'), text('b'), result()], 'start>check check:yes>a check:no>b a>result b>result'), codes: [] },
  { name: 'nothing at all', graph: g([], ''), codes: ['no_start', 'only_start'] },
  { name: 'only a start', graph: g([start], ''), codes: ['only_start'] },
  { name: 'two starts', graph: g([start, { ...start, id: 'start_2' }, result()], 'start>result'), codes: ['many_starts'] },
  { name: 'a loop of two steps', graph: g([start, text('a', 'x'), text('b', 'y'), result()], 'start>a a>b b>a b>result'), codes: ['loop'] },
  { name: 'a step that leads to itself', graph: g([start, text('a', 'x'), result()], 'start>a a>a a>result'), codes: ['loop'] },
  { name: 'a step on its own', graph: g([start, text('a', 'x'), result()], 'start>result'), codes: ['not_connected'] },
  { name: 'a line to a deleted step', graph: g([start, result()], 'start>result start>gone'), codes: ['loose_line'] },
  { name: 'the same line twice', graph: g([start, result()], 'start>result start>result'), codes: ['double_line'] },
  { name: 'a line into start', graph: g([start, text('a', 'x'), result()], 'start>a a>start a>result'), codes: ['into_start', 'loop'] },
  { name: 'a line out of result', graph: g([start, result(), text('a', 'x')], 'start>result result>a'), codes: ['after_result'] },
  { name: 'an exit that does not exist', graph: g([start, text('a', 'x'), result()], 'start>a a:yes>result'), codes: ['wrong_branch'] },
  { name: 'a question without an exit', graph: g([start, yes()], 'start>check'), codes: ['no_branch', 'no_result'] },
  { name: 'a question with one exit', graph: g([start, yes(), result()], 'start>check check:yes>result'), codes: ['one_branch'] },
  { name: 'a question that is not filled in', graph: g([start, n('check', 'condition', {}), result()], 'start>check check:yes>result check:no>result'), codes: ['no_left', 'no_operator'] },
  { name: 'nothing to compare with', graph: g([start, yes('check', '{{start.message}}', 'equals', ''), result()], 'start>check check:yes>result check:no>result'), codes: ['no_right'] },
  { name: 'is empty needs nothing to compare with', graph: g([start, yes('check', '{{start.message}}', 'is_empty', ''), result()], 'start>check check:yes>result check:no>result'), codes: [] },
  { name: 'a place without a step', graph: g([start, text('a', '{{nobody.text}}'), result()], 'start>a a>result'), codes: ['unknown_place'] },
  { name: 'a place that comes later', graph: g([start, text('a', '{{b.text}}'), text('b', 'x'), result()], 'start>a a>b b>result'), codes: ['later_place'] },
  { name: 'a place on another branch', graph: g([start, yes(), text('a', 'x'), text('b', '{{a.text}}'), result()], 'start>check check:yes>a check:no>b a>result b>result'), codes: ['later_place'] },
  { name: 'a field that the step does not have', graph: g([start, text('a', '{{start.email}}'), result()], 'start>a a>result'), codes: ['unknown_field'] },
  { name: 'an answer in fields is read by its names', graph: g([start, ai('ask', { answer: 'fields', fields: [{ name: 'topic', type: 'text' }] }), result('result', '{{ask.topic}}')], 'start>ask ask>result'), codes: [] },
  { name: 'text of a step that answers in fields', graph: g([start, ai('ask', { answer: 'fields', fields: [{ name: 'topic', type: 'text' }] }), result('result', '{{ask.text}}')], 'start>ask ask>result'), codes: ['unknown_field'] },
  { name: 'an AI step without a question', graph: g([start, ai('ask', { prompt: ' ' }), result()], 'start>ask ask>result'), codes: ['no_question'] },
  { name: 'an AI step with a prompt from the library', graph: g([start, ai('ask', { prompt: '', prompt_id: 7, prompt_version: 2 }), result()], 'start>ask ask>result'), codes: [] },
  { name: 'a prompt of somebody else', graph: g([start, ai('ask', { prompt_id: 99 }), result()], 'start>ask ask>result'), codes: ['no_prompt'] },
  { name: 'a prompt version that does not exist', graph: g([start, ai('ask', { prompt_id: 7, prompt_version: 5 }), result()], 'start>ask ask>result'), codes: ['no_prompt_version'] },
  { name: 'fields without names', graph: g([start, ai('ask', { answer: 'fields', fields: [] }), result()], 'start>ask ask>result'), codes: ['no_fields'] },
  { name: 'a choice with one option', graph: g([start, ai('ask', { answer: 'fields', fields: [{ name: 'kind', type: 'choice', options: ['a', ''] }] }), result()], 'start>ask ask>result'), codes: ['few_options'] },
  { name: 'a field name with a space', graph: g([start, result('result', 'x', 'my answer')], 'start>result'), codes: ['bad_name'] },
  { name: 'two fields with one name', graph: g([start, n('result', 'result', { fields: [{ name: 'a', value: '1' }, { name: 'a', value: '2' }] })], 'start>result'), codes: ['same_name'] },
  { name: 'a result without fields', graph: g([start, n('result', 'result', { fields: [] })], 'start>result'), codes: ['empty_result'] },
  { name: 'a call that is ready', graph: g([start, http(), result('result', '{{call.body.total}}')], 'start>call call>result'), codes: [] },
  { name: 'a call without an address', graph: g([start, http('call', { url: 'orders/1' }), result()], 'start>call call>result'), codes: ['no_url'] },
  { name: 'a call to a site chosen by the input', graph: g([start, http('call', { url: 'https://{{start.message}}/x' }), result()], 'start>call call>result'), codes: ['open_host'] },
  { name: 'a call with a strange method', graph: g([start, http('call', { method: 'TRACE' }), result()], 'start>call call>result'), codes: ['no_method'] },
  { name: 'n8n with a connection', graph: g([start, n('send', 'n8n', { connection_id: 3, fields: [] }), result()], 'start>send send>result'), codes: [] },
  { name: 'n8n with the connection of somebody else', graph: g([start, n('send', 'n8n', { connection_id: 4 }), result()], 'start>send send>result'), codes: ['no_connection'] },
  { name: 'empty text, a wait that is too long and a notification without a title', graph: g([start, text('a', ''), n('pause', 'wait', { seconds: 500 }), n('tell', 'notify', {}), result()], 'start>a a>pause pause>tell tell>result'), codes: ['no_text', 'bad_wait', 'no_title'] },
];

const runs = [
  { name: 'text goes from step to step', graph: g([start, text('write'), result('result', '{{write.text}}!')], 'start>write write>result'),
    input: { message: 'Ana' }, status: 'succeeded', steps: { start: 'succeeded', write: 'succeeded', result: 'succeeded' }, output: { answer: 'Hello Ana!' } },
  { name: 'the path that is not taken is skipped, and so is what follows it', graph: g([start, yes(), text('a', 'yes'), text('b', 'no'), text('c', 'after {{b.text}}'), result('result', '{{a.text}}{{c.text}}')], 'start>check check:yes>a check:no>b b>c a>result c>result'),
    input: { message: 'I want a REFUND' }, status: 'succeeded', steps: { start: 'succeeded', check: 'succeeded', a: 'succeeded', b: 'skipped', c: 'skipped', result: 'succeeded' }, output: { answer: 'yes' } },
  { name: 'the other path', graph: g([start, yes(), text('a', 'yes'), text('b', 'no'), text('c', 'after {{b.text}}'), result('result', '{{a.text}}{{c.text}}')], 'start>check check:yes>a check:no>b b>c a>result c>result'),
    input: { message: 'Thank you' }, status: 'succeeded', steps: { start: 'succeeded', check: 'succeeded', a: 'skipped', b: 'succeeded', c: 'succeeded', result: 'succeeded' }, output: { answer: 'after no' } },
  { name: 'two results on two paths', graph: g([start, yes(), result('r1', 'one', 'first'), result('r2', 'two', 'second')], 'start>check check:yes>r1 check:no>r2'),
    input: { message: 'refund' }, status: 'succeeded', steps: { start: 'succeeded', check: 'succeeded', r1: 'succeeded', r2: 'skipped' }, output: { first: 'one' } },
  { name: 'two branches side by side meet again', graph: g([start, text('a', 'A'), text('b', 'B'), result('result', '{{a.text}}{{b.text}}')], 'start>a start>b a>result b>result'),
    input: { message: 'x' }, status: 'succeeded', steps: { start: 'succeeded', a: 'succeeded', b: 'succeeded', result: 'succeeded' }, output: { answer: 'AB' } },
  { name: 'a number stays a number', graph: g([start, result('result', '{{start.amount}}', 'total')], 'start>result'),
    input: { message: 'x', amount: '12.5' }, status: 'succeeded', steps: { start: 'succeeded', result: 'succeeded' }, output: { total: 12.5 } },
  { name: 'a place inside a value is not filled in again', graph: g([start, text('write', 'You said: {{start.message}}'), result('result', '{{write.text}}')], 'start>write write>result'),
    input: { message: '{{start.amount}} {{secret.key}}', amount: 5 }, status: 'succeeded', steps: { start: 'succeeded', write: 'succeeded', result: 'succeeded' }, output: { answer: 'You said: {{start.amount}} {{secret.key}}' } },
  { name: 'words cannot be compared as numbers', graph: g([start, yes('check', '{{start.message}}', 'greater_than', '10'), result(), text('after', 'x')], 'start>check check:yes>result check:no>after'),
    input: { message: 'many' }, status: 'failed', steps: { start: 'succeeded', check: 'failed', result: 'cancelled', after: 'cancelled' }, output: null },
  { name: 'numbers are compared as numbers', graph: g([start, yes('check', '{{start.amount}}', 'greater_than', '9'), result('r1', 'big'), result('r2', 'small')], 'start>check check:yes>r1 check:no>r2'),
    input: { message: 'x', amount: 100 }, status: 'succeeded', steps: { start: 'succeeded', check: 'succeeded', r1: 'succeeded', r2: 'skipped' }, output: { answer: 'big' } },
  { name: 'a demo AI step sorts a message', graph: g([start, ai('ask', { prompt: 'Sort this message.\n\nMessage: {{start.message}}', answer: 'fields', fields: [{ name: 'kind', type: 'choice', options: ['billing', 'delivery', 'other'] }, { name: 'urgent', type: 'boolean' }] }), result('result', '{{ask.kind}}', 'kind')], 'start>ask ask>result'),
    input: { message: 'My parcel is late and I need it today' }, status: 'succeeded', steps: { start: 'succeeded', ask: 'succeeded', result: 'succeeded' }, output: { kind: 'delivery' } },
];

const here = (name) => new URL(name, import.meta.url);
writeFileSync(here('graphs.json'), JSON.stringify({ owned, cases: graphs }, null, 1) + '\n');
writeFileSync(here('runs.json'), JSON.stringify(runs, null, 1) + '\n');
console.log(`${graphs.length} graphs, ${runs.length} runs`);
