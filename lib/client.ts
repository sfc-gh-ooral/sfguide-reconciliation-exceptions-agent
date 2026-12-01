'use client';

// Browser-side data access. Sample mode reads the bundled capture (lib/mock/sample.json: synthetic rows
// and AI output captured from a live run). Live mode calls the API routes, and a failed live call
// surfaces as an error: it never falls back to sample data.
import sample from '@/lib/mock/sample.json';
import { HOSTED_EXAMPLE } from '@/lib/hosted';
import { preferSample } from '@/lib/mode';
import { checkAction } from '@/lib/rules';
import { SAMPLE_DELAY_MS } from '@/lib/sample-timing';
import { type AiText, type BreakAction, type BreakDetail, type BreakEvent, type ConfirmRead, DEFAULT_RULES, type Explanation, type Matching,
  type Overview, type Queue, type Rules, rulesKey, type TaskRun } from '@/lib/types';

interface SampleBundle {
  capturedAt: string; overview: Overview; matching: Record<string, Matching>; queue: Queue; breaks: Record<string, BreakDetail>;
  explanations: Record<string, Omit<Explanation, 'source' | 'latencyMs'> & { latencyMs: number }>;
  confirms: Record<string, Omit<ConfirmRead, 'source'>>; task: { result: string; ms: number };
  answers: { question: string; text: string; latencyMs: number }[];
}
const S = sample as unknown as SampleBundle;
export const CAPTURED_AT = S.capturedAt;
export const SAMPLE_QUESTIONS = S.answers.map((a) => a.question);

/** The planted stories in the synthetic data (see data/README.md), as entry points to break detail. */
export const STORY_BREAKS = [
  { id: 'BK-GL002307-BL002301', title: 'One counterparty, three spellings', hint: 'Third spelling scores 86 of 100, under the 90 threshold' },
  { id: 'BK-GL002310-BL002304', title: 'Month-end timing break', hint: 'Recurs every month end; bank values it next business day' },
  { id: 'BK-GL002312-BL002306', title: 'FX rounding just outside tolerance', hint: '0.62 USD against a 0.50 tolerance' },
  { id: 'BK-GL002313-BL002307', title: 'Confirm disagrees with the ledger', hint: 'AI_EXTRACT reads a net amount 1,750 EUR lower' },
  { id: 'BK-BL002308', title: 'Bounced between two teams', hint: '42 days old, reassigned 5 times' },
];

let modePromise: Promise<boolean> | undefined;
/** True when the server has a Snowflake connection and the reader hasn't chosen Sample. */
export function isLive(): Promise<boolean> {
  if (HOSTED_EXAMPLE) return Promise.resolve(false);
  modePromise ??= fetch('/api/mode').then((r) => r.json()).then((j) => j.mode === 'live' && !preferSample()).catch(() => false);
  return modePromise;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms: number) => ms - 800 + Math.round(Math.random() * 1600);

// Decisions taken in Sample mode are kept in this browser tab only.
const local = new Map<string, { status?: string; team?: string; teamName?: string; code?: string; note?: string; events: BreakEvent[] }>();
const TEAM_NAME = Object.fromEntries(S.queue.teams.map((t) => [t.TEAM_ID, t.NAME]));

function withLocal(d: BreakDetail): BreakDetail {
  const m = local.get(d.brk.BREAK_ID);
  if (!m) return { ...d, source: 'captured' };
  return { ...d, source: 'captured', events: [...d.events, ...m.events],
    brk: { ...d.brk, STATUS: m.status ?? d.brk.STATUS, TEAM_ID: m.team ?? d.brk.TEAM_ID, TEAM: m.teamName ?? d.brk.TEAM,
      RESOLUTION_CODE: m.code ?? d.brk.RESOLUTION_CODE, RESOLUTION_NOTE: m.note ?? d.brk.RESOLUTION_NOTE,
      SLA_STATUS: m.status && m.status !== 'OPEN' ? 'Closed' : d.brk.SLA_STATUS,
      REASSIGNMENTS: d.brk.REASSIGNMENTS + m.events.filter((e) => e.ACTION === 'REASSIGNED').length } };
}

export async function fetchOverview(): Promise<Overview> {
  if (await isLive()) return api('/api/overview');
  return { ...S.overview, source: 'captured' };
}

export async function fetchMatching(): Promise<Matching> {
  if (await isLive()) return api('/api/matching');
  return { ...S.matching[rulesKey(DEFAULT_RULES)], source: 'captured' };
}

export async function rerunMatching(r: Rules): Promise<Matching> {
  if (await isLive()) return api('/api/matching', post(r));
  const m = S.matching[rulesKey(r)];
  if (!m) throw new Error('No captured run is bundled for these settings.');
  await wait(jitter(SAMPLE_DELAY_MS.rerun));
  return { ...m, source: 'sample' };
}

export async function fetchQueue(): Promise<Queue> {
  if (await isLive()) return api('/api/queue');
  const rows = S.queue.rows
    .map((r) => { const m = local.get(r.BREAK_ID); return m?.team ? { ...r, TEAM_ID: m.team, TEAM: m.teamName ?? r.TEAM, REASSIGNMENTS: r.REASSIGNMENTS + 1 } : r; })
    .filter((r) => (local.get(r.BREAK_ID)?.status ?? 'OPEN') === 'OPEN');
  return { ...S.queue, rows, source: 'captured' };
}

export async function fetchBreak(id: string): Promise<BreakDetail> {
  if (await isLive()) return api(`/api/break?id=${encodeURIComponent(id)}`);
  const d = S.breaks[id];
  if (!d) throw new Error(`${id} isn’t in the bundled sample. Open a break from the queue, or run Live mode.`);
  return withLocal(d);
}

export async function explainBreak(id: string): Promise<Explanation> {
  if (await isLive()) return api(`/api/explain?id=${encodeURIComponent(id)}`);
  const e = S.explanations[id];
  if (!e) throw new Error('No sample explanation is bundled for this break.');
  await wait(jitter(SAMPLE_DELAY_MS.explain));
  return { ...e, model: 'scripted', source: 'sample' };
}

export async function rereadConfirm(id: string): Promise<ConfirmRead> {
  if (await isLive()) return api(`/api/confirm?id=${encodeURIComponent(id)}`);
  const c = S.confirms[id];
  if (!c) throw new Error('No sample confirm read is bundled for this break.');
  await wait(jitter(SAMPLE_DELAY_MS.confirm));
  return { ...c, source: 'sample' };
}

export async function sendAction(id: string, a: BreakAction): Promise<void> {
  if (await isLive()) { await api('/api/action', post({ id, ...a })); return; }
  const d = withLocal(S.breaks[id]);
  const err = checkAction(a, d);
  if (err) throw new Error(err);
  const m = local.get(id) ?? { events: [] };
  const ev = (ACTION: string, TEAM_ID: string, NOTE: string) => m.events.push({ EVENT_TS: 'just now (this browser)', ACTOR: 'You (Sample mode)', ACTION, TEAM_ID, NOTE });
  if (a.action === 'ACCEPT_FIX') { m.status = 'RESOLVED'; m.code = a.code; m.note = a.note; ev('FIX_ACCEPTED', d.brk.TEAM_ID, `${a.code}${a.note ? `: ${a.note}` : ''}`); }
  else if (a.action === 'REASSIGN') { m.team = a.team; m.teamName = TEAM_NAME[a.team]; ev('REASSIGNED', a.team, a.note); }
  else { m.status = 'WRITTEN_OFF'; m.code = 'WRITE_OFF'; m.note = a.reason; ev('WRITTEN_OFF', d.brk.TEAM_ID, a.reason); }
  local.set(id, m);
  await wait(500);
}

export async function runTask(): Promise<TaskRun> {
  if (await isLive()) return api('/api/task', post({}));
  await wait(jitter(SAMPLE_DELAY_MS.task));
  return { state: 'SUCCEEDED', result: S.task.result, ms: S.task.ms, source: 'sample' };
}

export async function ask(question: string): Promise<AiText> {
  if (await isLive()) return api('/api/ask', post({ question }));
  const hit = S.answers.find((a) => a.question.toLowerCase() === question.trim().toLowerCase());
  await wait(jitter(SAMPLE_DELAY_MS.ask));
  if (!hit) return { text: 'This example only has scripted answers for the suggested questions. Pick one of them, or run Live mode to ask the Cortex Agent anything about the open breaks.', latencyMs: 0, model: 'scripted', source: 'sample' };
  return { text: hit.text, latencyMs: hit.latencyMs, model: 'scripted', source: 'sample' };
}
