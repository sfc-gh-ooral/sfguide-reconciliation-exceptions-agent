// Captures the bundled Sample-mode data from a running Live-mode app (npm run dev with .env.local),
// so the no-account example shows the same synthetic rows and AI output captured from a live run.
// Usage: node scripts/capture-sample.mjs [http://localhost:3000] [--resume]
// Run it right after sql/setup.sql: it opens every break, asks the AI for each, runs the task once,
// and reruns matching for every tolerance combination, ending on the defaults.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const BASE = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000';
const PARTIAL = '.capture-partial.json';
const prev = process.argv.includes('--resume') && existsSync(PARTIAL) ? JSON.parse(readFileSync(PARTIAL, 'utf8')) : {};
const QUESTIONS = [
  'Which breaks over 10 days old involve the same counterparty?',
  'How many breaks has each team breached SLA on, and what are they worth?',
  'What were the most common resolution codes for timing differences before October?',
];
const GRID = { amountTolerance: [0.5, 1], dateWindowBd: [0, 1], fuzzyThreshold: [80, 90, 95] };
const DEFAULT = { amountTolerance: 0.5, dateWindowBd: 0, fuzzyThreshold: 90 };
const key = (r) => `${r.amountTolerance.toFixed(2)}|${r.dateWindowBd}|${r.fuzzyThreshold}`;

const get = async (path, body) => {
  const r = await fetch(BASE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const j = await r.json();
  if (!r.ok) throw new Error(`${path}: ${j.error}`);
  return j;
};
async function pool(items, fn, n = 4) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); }));
}
const out = { capturedAt: new Date().toISOString().slice(0, 10), overview: await get('/api/overview'), matching: prev.matching ?? {},
  queue: await get('/api/queue'), breaks: prev.breaks ?? {}, explanations: prev.explanations ?? {}, confirms: prev.confirms ?? {},
  task: prev.task, answers: prev.answers ?? [] };
const save = () => writeFileSync(PARTIAL, JSON.stringify(out));

const ids = out.queue.rows.map((r) => r.BREAK_ID);
await pool(ids.filter((id) => !out.explanations[id]), async (id) => {
  out.breaks[id] = await get(`/api/break?id=${id}`);
  const e = await get(`/api/explain?id=${id}`);
  out.explanations[id] = { root_cause: e.root_cause, suggested_fix: e.suggested_fix, resolution_code: e.resolution_code, confidence: e.confidence, latencyMs: e.latencyMs };
  if (out.breaks[id].confirm && !out.confirms[id]) {
    const c = await get(`/api/confirm?id=${id}`);
    out.confirms[id] = { FILE_NAME: c.FILE_NAME, FIELDS: c.FIELDS, latencyMs: c.latencyMs };
  }
  save(); console.log('captured', id, e.latencyMs, 'ms');
});
for (const question of QUESTIONS.filter((q) => !out.answers.some((a) => a.question === q))) {
  const a = await get('/api/ask', { question });
  out.answers.push({ question, text: a.text, latencyMs: a.latencyMs });
  save(); console.log('answered', question, a.latencyMs, 'ms');
}
if (!out.task) { const t = await get('/api/task', {}); out.task = { result: t.result, ms: t.ms }; save(); console.log('task', t.result, t.ms, 'ms'); }
out.matching[key(DEFAULT)] = await get('/api/matching');
for (const amountTolerance of GRID.amountTolerance) for (const dateWindowBd of GRID.dateWindowBd) for (const fuzzyThreshold of GRID.fuzzyThreshold) {
  const r = { amountTolerance, dateWindowBd, fuzzyThreshold };
  if (key(r) === key(DEFAULT) || out.matching[key(r)]) continue;
  out.matching[key(r)] = await get('/api/matching', r);
  save(); console.log('rerun', key(r), out.matching[key(r)].run.ms, 'ms', out.matching[key(r)].run.result);
}
// Back to the defaults; the default entry keeps a run record so Sample "Reset" has one to replay.
out.matching[key(DEFAULT)] = await get('/api/matching', DEFAULT);
console.log('reset', out.matching[key(DEFAULT)].run.result);

const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
out.breaks = sortKeys(out.breaks); out.explanations = sortKeys(out.explanations); out.confirms = sortKeys(out.confirms); out.matching = sortKeys(out.matching);
// Redact the connected user name if any captured text contains it.
const user = process.env.SNOWFLAKE_USERNAME;
let text = JSON.stringify(out);
if (user) text = text.replace(new RegExp(user, 'gi'), '<YOUR_USER>');
writeFileSync('lib/mock/sample.json', text + '\n');
console.log('wrote lib/mock/sample.json with', ids.length, 'breaks');
