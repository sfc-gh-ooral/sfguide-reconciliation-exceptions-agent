'use client';

import { ArrowRight, Play } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Reasoning } from '@/components/Reasoning';
import { Card, ErrorBox, Kpi, money, pct, PoweredBy, Skeleton, SourceChip, Tag } from '@/components/ui';
import { useAsync } from '@/components/useAsync';
import { fetchOverview, runTask, STORY_BREAKS } from '@/lib/client';
import type { TaskRun } from '@/lib/types';

const tick = { fontSize: 11, fill: 'var(--muted)' };
const tip = { contentStyle: { background: 'var(--paper)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--text)' } };
// Legend text in the text colour; Recharts defaults it to the series fill, which fails contrast for the mint and lilac series.
const legend = { wrapperStyle: { fontSize: 12 }, formatter: (v: string) => <span style={{ color: 'var(--text-2)' }}>{v}</span> };

export default function OverviewPage() {
  const [nonce, setNonce] = useState(0);
  const { data, error, loading } = useAsync(fetchOverview, [nonce], true);
  const [run, setRun] = useState<{ busy: boolean; out?: TaskRun; err?: string }>({ busy: false });

  const runNow = async () => {
    setRun({ busy: true });
    try { const out = await runTask(); setRun({ busy: false, out }); setNonce((n) => n + 1); }
    catch (e) { setRun({ busy: false, err: String((e as Error).message) }); }
  };

  if (error) return <ErrorBox error={error} />;
  if (loading || !data) return <Skeleton rows={4} />;
  const k = data.kpis;
  const passes = Object.fromEntries(data.passes.map((p) => [p.PASS, p.PAIRS]));
  const trend = data.trend.map((t) => ({ ...t, day: t.D.slice(5), AUTO: t.TOLERANCE + t.FUZZY }));

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="eyebrow">Overview</div>
          <h1 className="page-title">Cash and custody reconciliation, statement date 2 Nov 2026</h1>
          <p className="text-sm text-2 mt-1 max-w-3xl">Ledger entries are matched to bank statement lines in three passes, ledger positions are compared with the custodian, and what is left becomes a break with an owner and an SLA.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SourceChip source={data.source} />
          <button className="btn btn-primary" onClick={runNow} disabled={run.busy}><Play className="w-4 h-4" aria-hidden />Run daily recon</button>
        </div>
      </div>

      {(run.busy || run.out || run.err) && (
        <div className="max-w-2xl">
          {run.busy && <Reasoning kind="task" />}
          {run.err && <ErrorBox error={run.err} />}
          {run.out && !run.busy && (
            <div className="ai-panel text-sm flex items-center gap-2 flex-wrap" role="status">
              <Tag tone={run.out.source === 'sample' ? 'warn' : 'match'}>{run.out.source === 'sample' ? 'Sample run' : `Task ${run.out.state.toLowerCase()}`}</Tag>
              <span><strong>DAILY_RECON_TASK:</strong> {run.out.result} in {(run.out.ms / 1000).toFixed(1)} s{run.out.source === 'sample' ? ' (replayed from a live run)' : ''}.</span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label="Match rate" value={pct(k.matchRate)} tone="good" sub={<>{k.matchedItems.toLocaleString()} of {k.items.toLocaleString()} items</>} />
        <Kpi label="Matched beyond exact" value={k.autoMatchedPairs.toLocaleString()} tone="good" sub={<>{passes.TOLERANCE ?? 0} tolerance, {passes.FUZZY ?? 0} fuzzy pairs</>} />
        <Kpi label="Open breaks" value={k.openBreaks.toLocaleString()} tone="bad" sub={<>{money(k.openValueUsd)} absolute value</>} />
        <Kpi label="SLA breached" value={k.breached.toLocaleString()} tone="warn" sub="business days over team SLA" />
        <Kpi label="Oldest break" value={`${k.oldestDays} days`} tone="bad" sub="calendar days open" />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2" title="Matched beyond exact, and breaks opened, by value date"
          sub={`Exact pass: ${(passes.EXACT ?? 0).toLocaleString()} pairs over the window (not shown, about ${Math.round((passes.EXACT ?? 0) / Math.max(1, trend.length))} a day)`}
          right={<PoweredBy>Dynamic Tables</PoweredBy>}>
          <div className="h-64 relative">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend} margin={{ top: 6, right: 8, bottom: 0, left: -16 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tick={tick} interval={3} tickLine={false} axisLine={false} />
                <YAxis tick={tick} allowDecimals={false} tickLine={false} axisLine={false} />
                <Tooltip {...tip} />
                <Legend {...legend} />
                <Bar dataKey="TOLERANCE" name="Tolerance pass" stackId="a" fill="var(--chart-tol)" />
                <Bar dataKey="FUZZY" name="Fuzzy pass" stackId="a" fill="var(--chart-fuzzy)" radius={[3, 3, 0, 0]} />
                <Line dataKey="OPENED" name="Breaks opened (still open)" stroke="var(--chart-break)" strokeWidth={2} dot={{ r: 2 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Open breaks by age" sub="Count and absolute USD value" right={<Link href="/queue" className="text-xs font-semibold underline">Queue</Link>}>
          <div className="space-y-2.5">
            {data.aging.map((a) => {
              const max = Math.max(...data.aging.map((x) => x.N), 1);
              return (
                <div key={a.BUCKET} className="text-sm">
                  <div className="flex justify-between gap-2"><span className="text-2">{a.BUCKET}</span><span className="num tabular">{a.N} · {money(a.VALUE_USD)}</span></div>
                  <div className="h-2 rounded-full mt-1" style={{ background: 'var(--surface-2)' }}>
                    <div className="h-2 rounded-full" style={{ width: `${(a.N / max) * 100}%`, background: a.BUCKET.startsWith('Over') || a.BUCKET.startsWith('11') ? 'var(--break)' : 'var(--ink)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card title="Planted stories in this data set" sub="Open the break to see both sides, the confirm and the AI root cause" className="lg:col-span-2">
          <ul className="grid sm:grid-cols-2 gap-2">
            {STORY_BREAKS.map((s, i) => (
              <li key={s.id}>
                <Link href={`/break?id=${s.id}`} className="flex items-start gap-3 p-3 rounded-lg border no-underline hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>
                  <span className="num text-xs font-bold rounded-md px-1.5 py-0.5" style={{ background: 'var(--ink-soft)', color: 'var(--ink)' }}>{i + 1}</span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{s.title}</span><span className="block text-xs muted">{s.hint}</span></span>
                  <ArrowRight className="w-4 h-4 muted shrink-0 mt-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Open breaks by type" right={<PoweredBy>AI_CLASSIFY</PoweredBy>}>
          <ul className="text-sm divide-y" style={{ borderColor: 'var(--border)' }}>
            {data.byType.map((t) => (
              <li key={t.BREAK_TYPE} className="flex justify-between gap-3 py-2" style={{ borderColor: 'var(--border)' }}>
                <span className="min-w-0">{t.BREAK_TYPE}</span><span className="num tabular shrink-0">{t.N} · {money(t.VALUE_USD)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Breaks resolved per month, June to September" sub="From the break history: closed automatically by a rerun versus by an analyst">
        <div className="h-52 relative">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.resolvedMonthly} margin={{ top: 6, right: 8, bottom: 0, left: -16 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="MONTH" tick={tick} tickLine={false} axisLine={false} />
              <YAxis tick={tick} allowDecimals={false} tickLine={false} axisLine={false} />
              <Tooltip {...tip} />
              <Legend {...legend} />
              <Bar dataKey="AUTO" name="Auto-resolved" stackId="r" fill="var(--chart-tol)" />
              <Bar dataKey="ANALYST" name="Resolved by an analyst" stackId="r" fill="var(--chart-exact)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
