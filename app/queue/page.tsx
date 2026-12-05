'use client';

import { ArrowDownUp, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { AskPanel } from '@/components/AskPanel';
import { Card, ErrorBox, money, PoweredBy, Skeleton, slaTone, SourceChip, Tag, usd } from '@/components/ui';
import { useAsync } from '@/components/useAsync';
import { fetchQueue } from '@/lib/client';
import type { QueueRow } from '@/lib/types';

type SortKey = 'AGE_DAYS' | 'AMOUNT_USD' | 'COUNTERPARTY' | 'REASSIGNMENTS';
type Sort = { k: SortKey; desc: boolean };

function Th({ k, children, right, sort, setSort }: { k: SortKey; children: string; right?: boolean; sort: Sort; setSort: (s: Sort) => void }) {
  return (
    <th className={right ? 'text-right' : ''} aria-sort={sort.k === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button onClick={() => setSort({ k, desc: sort.k === k ? !sort.desc : true })}>{children}<ArrowDownUp className="w-3 h-3" aria-hidden /></button>
    </th>
  );
}

export default function QueuePage() {
  const router = useRouter();
  const { data, error, loading } = useAsync(fetchQueue, []);
  const [team, setTeam] = useState('ALL');
  const [sla, setSla] = useState('ALL');
  const [type, setType] = useState('ALL');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>({ k: 'AGE_DAYS', desc: true });

  const rows = useMemo(() => {
    if (!data) return [];
    const f = data.rows.filter((r) => (team === 'ALL' || r.TEAM_ID === team) && (sla === 'ALL' || r.SLA_STATUS === sla) && (type === 'ALL' || r.BREAK_TYPE === type)
      && (!q || `${r.COUNTERPARTY} ${r.BREAK_ID} ${r.ACCOUNT_ID}`.toLowerCase().includes(q.toLowerCase())));
    const v = (r: QueueRow) => r[sort.k];
    return [...f].sort((a, b) => { const x = v(a), y = v(b); const c = typeof x === 'number' ? (x as number) - (y as number) : String(x).localeCompare(String(y)); return sort.desc ? -c : c; });
  }, [data, team, sla, type, q, sort]);

  if (error) return <ErrorBox error={error} />;
  if (loading || !data) return <Skeleton rows={5} />;
  const types = [...new Set(data.rows.map((r) => r.BREAK_TYPE))].sort();

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="eyebrow">Exception queue</div>
          <h1 className="page-title">{data.rows.length} open breaks across {data.teams.length} teams</h1>
          <p className="text-sm text-2 mt-1">Each break is routed by its AI_CLASSIFY type. SLA counts business days from the oldest item in the break.</p>
        </div>
        <SourceChip source={data.source} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {data.teams.map((t) => {
          const mine = data.rows.filter((r) => r.TEAM_ID === t.TEAM_ID);
          const br = mine.filter((r) => r.SLA_STATUS === 'Breached').length;
          return (
            <button key={t.TEAM_ID} onClick={() => setTeam(team === t.TEAM_ID ? 'ALL' : t.TEAM_ID)} aria-pressed={team === t.TEAM_ID}
              className="card p-4 text-left cursor-pointer" style={team === t.TEAM_ID ? { borderColor: 'var(--ink)', boxShadow: '0 0 0 1px var(--ink)' } : undefined}>
              <div className="eyebrow">{t.NAME}</div>
              <div className="num text-2xl font-bold tabular">{mine.length}</div>
              <div className="text-xs muted">SLA {t.SLA_BD} business days · lead {t.LEAD}</div>
              <div className="mt-2 flex gap-1.5 flex-wrap">{br > 0 && <Tag tone="break">{br} breached</Tag>}<Tag>{money(mine.reduce((s, r) => s + r.AMOUNT_USD, 0))}</Tag></div>
            </button>
          );
        })}
      </div>

      <Card title="Ask about the queue" right={<PoweredBy>Cortex Agent · BREAKS_SV</PoweredBy>}><AskPanel compact /></Card>

      <Card title="Breaks" sub={`${rows.length} shown`}>
        <div className="flex flex-wrap gap-2 mb-3">
          <label className="relative flex-1 min-w-[180px]"><span className="sr-only">Search</span>
            <Search className="w-4 h-4 muted absolute left-2.5 top-2.5" aria-hidden />
            <input className="field !pl-8" placeholder="Counterparty, break or account" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <label><span className="sr-only">SLA</span><select className="field !w-auto" value={sla} onChange={(e) => setSla(e.target.value)}>
            <option value="ALL">Any SLA status</option><option>Breached</option><option>Due today</option><option>Within SLA</option></select></label>
          <label><span className="sr-only">Type</span><select className="field !w-auto max-w-[260px]" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="ALL">Any break type</option>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label><span className="sr-only">Team</span><select className="field !w-auto" value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="ALL">Any team</option>{data.teams.map((t) => <option key={t.TEAM_ID} value={t.TEAM_ID}>{t.NAME}</option>)}</select></label>
        </div>
        {/* Phones: one stacked row per break so value, age and SLA stay visible; the table takes over at md. */}
        <ul className="md:hidden divide-y -mx-4 border-t" style={{ borderColor: 'var(--border)' }}>
          {rows.map((r) => (
            <li key={r.BREAK_ID} style={{ borderColor: 'var(--border)' }}>
              <Link href={`/break?id=${r.BREAK_ID}`} className="block px-4 py-3 no-underline hover:bg-[var(--ink-soft)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{r.COUNTERPARTY}</div>
                    <div className="mono text-[11px] font-semibold break-all" style={{ color: 'var(--ink)' }}>{r.BREAK_ID}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="num text-sm font-bold tabular">{r.RECON === 'Positions' ? '—' : usd(r.AMOUNT_USD)}</div>
                    <div className="num text-xs muted">{r.AGE_DAYS}d{r.REASSIGNMENTS ? ` · ${r.REASSIGNMENTS} moves` : ''}</div>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-2">
                  <Tag tone={slaTone(r.SLA_STATUS)}>{r.SLA_STATUS}</Tag><span>{r.BREAK_TYPE}</span><span className="muted">· {r.TEAM}</span>
                </div>
              </Link>
            </li>
          ))}
          {!rows.length && <li className="px-4 py-3 text-sm muted">No breaks match these filters.</li>}
        </ul>
        <div className="hidden md:block overflow-x-auto relative">
          <table className="data-table min-w-[860px]">
            <thead><tr><th>Break</th><Th k="COUNTERPARTY" sort={sort} setSort={setSort}>Counterparty</Th><th>Type</th><th>Team</th><Th k="AMOUNT_USD" right sort={sort} setSort={setSort}>Value</Th><Th k="AGE_DAYS" right sort={sort} setSort={setSort}>Age</Th><th>SLA</th><Th k="REASSIGNMENTS" right sort={sort} setSort={setSort}>Moves</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.BREAK_ID} className="click" onClick={() => router.push(`/break?id=${r.BREAK_ID}`)}>
                  <td><Link href={`/break?id=${r.BREAK_ID}`} onClick={(e) => e.stopPropagation()} className="mono text-xs font-semibold no-underline" style={{ color: 'var(--ink)' }}>{r.BREAK_ID}</Link>
                    <div className="text-[11px] muted">{r.RECON} · {r.ACCOUNT_ID}</div></td>
                  <td>{r.COUNTERPARTY}</td>
                  <td className="text-xs">{r.BREAK_TYPE}</td>
                  <td className="text-xs">{r.TEAM}</td>
                  <td className="num text-right tabular">{r.RECON === 'Positions' ? '—' : usd(r.AMOUNT_USD)}</td>
                  <td className="num text-right tabular">{r.AGE_DAYS}d</td>
                  <td><Tag tone={slaTone(r.SLA_STATUS)}>{r.SLA_STATUS}</Tag></td>
                  <td className="num text-right tabular">{r.REASSIGNMENTS || ''}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="muted">No breaks match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
