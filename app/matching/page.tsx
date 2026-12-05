'use client';

import { ChevronRight, RotateCcw, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Reasoning } from '@/components/Reasoning';
import { amt, Card, ErrorBox, PoweredBy, Skeleton, SourceChip, Tag } from '@/components/ui';
import { useAsync } from '@/components/useAsync';
import { fetchMatching, rerunMatching } from '@/lib/client';
import { DEFAULT_RULES, type Matching, RULE_CHOICES, type Rules } from '@/lib/types';

const PASS_INFO: Record<string, { title: string; how: string; cap: string }> = {
  EXACT: { title: 'Exact', how: 'Same account, amount, value date and counterparty text', cap: 'Dynamic Table P1_EXACT' },
  TOLERANCE: { title: 'Tolerance', how: 'Same counterparty; amount and value date within the rules', cap: 'Dynamic Table P2_TOLERANCE' },
  FUZZY: { title: 'Fuzzy', how: 'Counterparty names compared after normalizing and aliases', cap: 'JAROWINKLER_SIMILARITY in P3_FUZZY' },
};

function Choice<T extends number>({ label, hint, value, options, format, onChange, disabled }: {
  label: string; hint: string; value: T; options: readonly T[]; format: (v: T) => string; onChange: (v: T) => void; disabled: boolean;
}) {
  return (
    <div>
      <div className="text-sm font-semibold">{label}</div>
      <div className="text-xs muted mb-2">{hint}</div>
      <div className="seg" role="group" aria-label={label}>
        {options.map((o) => <button key={o} aria-pressed={o === value} onClick={() => onChange(o)} disabled={disabled}>{format(o)}</button>)}
      </div>
    </div>
  );
}

export default function MatchingPage() {
  const first = useAsync(fetchMatching, []);
  const [rules, setRules] = useState<Rules>();
  const [result, setResult] = useState<Matching>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  if (first.error) return <ErrorBox error={first.error} />;
  if (first.loading || !first.data) return <Skeleton rows={4} />;
  const before = first.data;
  const m = result ?? before;
  const r = rules ?? m.rules;
  const changed = JSON.stringify(r) !== JSON.stringify(m.rules);

  const rerun = async (next: Rules) => {
    setBusy(true); setErr(undefined);
    try { const out = await rerunMatching(next); setResult(out); setRules(out.rules); }
    catch (e) { setErr(String((e as Error).message)); }
    finally { setBusy(false); }
  };
  const pairs = (x: Matching, p: string) => x.passes.find((q) => q.PASS === p)?.PAIRS ?? 0;
  // More matched pairs is good; more open breaks is bad.
  const delta = (now: number, was: number, upIsGood = true) => (now === was ? null
    : <span className="num text-xs font-bold" style={{ color: (now > was) === upIsGood ? 'var(--match)' : 'var(--break)' }}>{now > was ? '+' : '−'}{Math.abs(now - was)}</span>);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="eyebrow">Matching</div>
          <h1 className="page-title">Three passes, each on what the last one left</h1>
          <p className="text-sm text-2 mt-1 max-w-3xl">Change a tolerance and rerun: the rules are saved to <code>MATCH_RULES</code>, the pass Dynamic Tables refresh, and the exception queue gains or loses breaks to match.</p>
        </div>
        <div className="flex gap-2 flex-wrap"><SourceChip source={m.source} ms={m.run?.ms} /><PoweredBy>Dynamic Tables</PoweredBy></div>
      </div>

      <div className={`grid md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-stretch gap-2 ${busy ? 'rerunning' : ''}`}>
        {(['EXACT', 'TOLERANCE', 'FUZZY'] as const).map((p) => (
          <div key={p} className="contents">
            <div className="card p-4">
              <div className="flex items-center justify-between gap-2"><div className="eyebrow">Pass · {PASS_INFO[p].title}</div>{result && delta(pairs(m, p), pairs(before, p))}</div>
              <div className="num text-3xl font-bold tabular mt-1">{pairs(m, p).toLocaleString()}</div>
              <div className="text-xs muted">pairs matched</div>
              <div className="text-xs text-2 mt-2">{PASS_INFO[p].how}</div>
              <div className="text-[11px] mt-2 font-semibold" style={{ color: 'var(--ink)' }}>{PASS_INFO[p].cap}</div>
            </div>
            <ChevronRight className="hidden md:block self-center muted w-5 h-5" aria-hidden />
          </div>
        ))}
        <div className="card p-4" style={{ borderColor: 'color-mix(in srgb, var(--break) 45%, var(--border))' }}>
          <div className="flex items-center justify-between gap-2"><div className="eyebrow" style={{ color: 'var(--break)' }}>Left as breaks</div>{result && delta(m.openBreaks, before.openBreaks, false)}</div>
          <div className="num text-3xl font-bold tabular mt-1">{m.openBreaks}</div>
          <div className="text-xs muted">open breaks</div>
          <div className="text-xs text-2 mt-2">{m.unmatchedGl} ledger and {m.unmatchedBank} statement items unmatched, plus {m.positionBreaks} position differences</div>
          <div className="text-[11px] mt-2 font-semibold" style={{ color: 'var(--ink)' }}>Dynamic Table CANDIDATE_BREAKS</div>
        </div>
      </div>

      <Card title="Tolerances" sub="Applied to every currency. The defaults are 0.50, 0 business days and 90."
        right={<>
          <button className="btn" onClick={() => rerun(DEFAULT_RULES)} disabled={busy || JSON.stringify(m.rules) === JSON.stringify(DEFAULT_RULES)}><RotateCcw className="w-4 h-4" aria-hidden />Reset to defaults</button>
          <button className="btn btn-primary" onClick={() => rerun(r)} disabled={busy || !changed}><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} aria-hidden />Rerun matching</button>
        </>}>
        <div className="grid sm:grid-cols-3 gap-5">
          <Choice label="Amount tolerance" hint="Largest difference accepted, account currency" value={r.amountTolerance} options={RULE_CHOICES.amountTolerance}
            format={(v) => v.toFixed(2)} onChange={(v) => setRules({ ...r, amountTolerance: v })} disabled={busy} />
          <Choice label="Value-date window" hint="Business days between ledger and bank" value={r.dateWindowBd} options={RULE_CHOICES.dateWindowBd}
            format={(v) => `${v} day${v === 1 ? '' : 's'}`} onChange={(v) => setRules({ ...r, dateWindowBd: v })} disabled={busy} />
          <Choice label="Name similarity threshold" hint="Jaro-Winkler score out of 100 for the fuzzy pass" value={r.fuzzyThreshold} options={RULE_CHOICES.fuzzyThreshold}
            format={(v) => String(v)} onChange={(v) => setRules({ ...r, fuzzyThreshold: v })} disabled={busy} />
        </div>
        <div className="mt-4 max-w-2xl">
          {busy && <Reasoning kind="rerun" />}
          {err && <ErrorBox error={err} />}
          {result?.run && !busy && (
            <div className="ai-panel text-sm" role="status">
              <Tag tone={result.source === 'sample' ? 'warn' : 'match'}>{result.source === 'sample' ? 'Sample run' : 'Live run'}</Tag>{' '}
              Rerun {result.source === 'sample' ? 'replayed from a live capture' : 'finished'} in {(result.run.ms / 1000).toFixed(1)} s: {result.run.result}.
              {result.source === 'sample' && <span className="muted"> Other screens keep the default rules in Sample mode.</span>}
            </div>
          )}
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Lowest-scoring fuzzy matches" sub="The names that only matched because the threshold allowed them" right={<PoweredBy>JAROWINKLER_SIMILARITY · EDITDISTANCE</PoweredBy>}>
          <div className="overflow-x-auto relative">
            <table className="data-table [&_th]:whitespace-normal">
              <thead><tr><th>Ledger name</th><th>Statement text</th><th className="text-right">Score</th><th className="text-right">Edits</th></tr></thead>
              <tbody>
                {m.fuzzyExamples.map((f, i) => (
                  <tr key={i}><td>{f.GL_CPTY}</td><td className="mono text-xs [overflow-wrap:anywhere]">{f.BANK_CPTY}</td><td className="num text-right tabular">{f.SIM}</td><td className="num text-right tabular">{f.EDIT}</td></tr>
                ))}
                {!m.fuzzyExamples.length && <tr><td colSpan={4} className="muted">No fuzzy matches at this threshold.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Widest tolerance matches" sub="Largest date gap, then largest amount difference the rules accepted">
          <div className="overflow-x-auto relative">
            <table className="data-table">
              <thead><tr><th>Counterparty</th><th className="text-right">Amount diff</th><th className="text-right">Date gap</th></tr></thead>
              <tbody>
                {m.toleranceExamples.map((t, i) => (
                  <tr key={i}><td>{t.CPTY}</td><td className="num text-right tabular">{amt(t.AMOUNT_DIFF, t.CURRENCY)}</td><td className="num text-right tabular">{t.BD_GAP} bd</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
