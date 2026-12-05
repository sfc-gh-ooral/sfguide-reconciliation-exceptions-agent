'use client';

import { ArrowLeft, FileText, ScanText, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Reasoning } from '@/components/Reasoning';
import { amt, Card, ErrorBox, nice, PoweredBy, SampleAiBadge, Skeleton, slaTone, SourceChip, Tag, usd } from '@/components/ui';
import { useAsync } from '@/components/useAsync';
import { explainBreak, fetchBreak, rereadConfirm, sendAction } from '@/lib/client';
import { type BreakDetail, type ConfirmRead, type Explanation, RESOLUTION_CODES, TEAM_IDS } from '@/lib/types';

const TEAM_NAME: Record<string, string> = { CASH_OPS: 'Cash Operations', SETTLEMENTS: 'Securities Settlements', FX_OPS: 'FX Operations', TREASURY: 'Treasury' };
const CONFIRM_LABEL: Record<string, string> = { trade_id: 'Trade ID', trade_date: 'Trade date', settlement_date: 'Settlement date', counterparty: 'Counterparty',
  security: 'Security', side: 'Side', quantity: 'Quantity', gross_amount: 'Gross amount', commission: 'Commission', net_settlement_amount: 'Net settlement amount', currency: 'Currency' };

export default function BreakPage() {
  return <Suspense fallback={<Skeleton rows={4} />}><BreakView /></Suspense>;
}

function BreakView() {
  const id = useSearchParams().get('id') ?? '';
  const [nonce, setNonce] = useState(0);
  const { data, error, loading } = useAsync(() => fetchBreak(id), [id, nonce], true);
  if (error) return <ErrorBox error={error} />;
  if (loading || !data) return <Skeleton rows={4} />;
  return <Detail key={id} d={data} onChange={() => setNonce((n) => n + 1)} />;
}

function Side({ kind, title, children, missing }: { kind: 'ledger' | 'statement'; title: string; children?: React.ReactNode; missing?: string }) {
  return (
    <div className={`side ${kind} ${missing ? 'missing' : ''}`}>
      <div className="eyebrow mb-2">{title}</div>
      {missing ? <div className="text-sm py-4">{missing}</div> : children}
    </div>
  );
}

function Detail({ d, onChange }: { d: BreakDetail; onChange: () => void }) {
  const b = d.brk;
  const [ex, setEx] = useState<{ busy: boolean; out?: Explanation; err?: string }>({ busy: false });
  const [cf, setCf] = useState<{ busy: boolean; out?: ConfirmRead; err?: string }>({ busy: false });
  const explain = async () => {
    setEx({ busy: true });
    try { setEx({ busy: false, out: await explainBreak(b.BREAK_ID) }); } catch (e) { setEx({ busy: false, err: String((e as Error).message) }); }
  };
  const reread = async () => {
    setCf({ busy: true });
    try { setCf({ busy: false, out: await rereadConfirm(b.BREAK_ID) }); } catch (e) { setCf({ busy: false, err: String((e as Error).message) }); }
  };
  const fields = cf.out?.FIELDS ?? d.confirm?.FIELDS;
  const diff = d.gl && d.bank ? d.gl.AMOUNT - d.bank.AMOUNT : null;
  const confirmNet = fields?.net_settlement_amount ? Number(String(fields.net_settlement_amount).replace(/[^0-9.-]/g, '')) : null;
  const open = b.STATUS === 'OPEN';

  return (
    <div className="space-y-5">
      <Link href="/queue" className="inline-flex items-center gap-1 text-sm font-semibold no-underline muted hover:underline"><ArrowLeft className="w-4 h-4" aria-hidden />Exception queue</Link>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="eyebrow mono">{b.BREAK_ID}</div>
          <h1 className="page-title">{b.COUNTERPARTY}</h1>
          <div className="flex flex-wrap gap-1.5 mt-2">
            <Tag tone="ink">{b.BREAK_TYPE}</Tag><Tag>{b.RECON} · {b.ACCOUNT_ID}</Tag><Tag>{b.TEAM}</Tag>
            <Tag tone={slaTone(b.SLA_STATUS)}>{b.SLA_STATUS === 'Closed' ? nice(b.STATUS) : `${b.SLA_STATUS} · ${b.AGE_BD} of ${b.SLA_BD} bd`}</Tag>
            {b.REASSIGNMENTS > 0 && <Tag tone="warn">Reassigned {b.REASSIGNMENTS} times</Tag>}
          </div>
        </div>
        <div className="text-right">
          <div className="num text-2xl font-bold tabular">{b.RECON === 'Positions' ? `${(d.position?.QTY_DIFF ?? 0).toLocaleString()} units` : usd(b.AMOUNT_USD)}</div>
          <div className="text-xs muted">{b.AGE_DAYS} days open since {b.OPENED_DATE}</div>
          <div className="mt-1"><SourceChip source={d.source} /></div>
        </div>
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_400px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          {d.position ? (
            <div className="seam">
              <Side kind="ledger" title="Ledger position" missing={d.position.LEDGER_QTY === null ? 'Not in the ledger' : undefined}>
                <div className="num text-xl font-bold">{d.position.LEDGER_QTY?.toLocaleString()}</div><div className="text-sm text-2">{d.position.SECURITY_ID} · {d.position.DESCRIPTION}</div>
              </Side>
              <div className="seam-mid"><div className="seam-line" /><span className="seam-diff">{d.position.QTY_DIFF > 0 ? '+' : ''}{d.position.QTY_DIFF.toLocaleString()}</span><div className="seam-line" /></div>
              <Side kind="statement" title="Custodian holding" missing={d.position.CUSTODIAN_QTY === null ? 'Not at the custodian' : undefined}>
                <div className="num text-xl font-bold">{d.position.CUSTODIAN_QTY?.toLocaleString()}</div><div className="text-sm text-2">{d.position.SECURITY_ID} · {d.position.DESCRIPTION}</div>
              </Side>
            </div>
          ) : (
            <div className="seam">
              <Side kind="ledger" title="Ledger entry" missing={d.gl ? undefined : 'No ledger entry found'}>
                {d.gl && <>
                  <div className="num text-xl font-bold tabular">{amt(d.gl.AMOUNT, d.gl.CURRENCY)}</div>
                  <dl className="kv mt-2"><dt>Value date</dt><dd className="num">{d.gl.VALUE_DATE}</dd><dt>Counterparty</dt><dd>{d.gl.COUNTERPARTY}</dd>
                    <dt>Reference</dt><dd className="num">{d.gl.REFERENCE}</dd><dt>Description</dt><dd>{d.gl.DESCRIPTION}</dd><dt>Entry</dt><dd className="num">{d.gl.ENTRY_ID}</dd></dl>
                </>}
              </Side>
              <div className="seam-mid">
                <div className="seam-line" />
                {diff !== null ? <span className="seam-diff">Δ {amt(diff)}</span> : <span className="seam-diff">one-sided</span>}
                {d.gl && d.bank && d.gl.VALUE_DATE !== d.bank.VALUE_DATE && <span className="seam-diff">dates differ</span>}
                <div className="seam-line" />
              </div>
              <Side kind="statement" title="Bank statement line" missing={d.bank ? undefined : 'No statement line found'}>
                {d.bank && <>
                  <div className="num text-xl font-bold tabular">{amt(d.bank.AMOUNT, d.bank.CURRENCY)}</div>
                  <dl className="kv mt-2"><dt>Value date</dt><dd className="num">{d.bank.VALUE_DATE}</dd><dt>Counterparty</dt><dd className="mono text-xs">{d.bank.COUNTERPARTY_TEXT}</dd>
                    <dt>Narrative</dt><dd>{d.bank.NARRATIVE}</dd><dt>Bank ref</dt><dd className="num">{d.bank.BANK_REF}</dd><dt>Line</dt><dd className="num">{d.bank.LINE_ID}</dd></dl>
                </>}
              </Side>
            </div>
          )}

          {d.names && (
            <Card title="Counterparty names" sub={`Fuzzy threshold ${d.rules.fuzzyThreshold}; tolerance ${d.rules.amountTolerance.toFixed(2)}; date window ${d.rules.dateWindowBd} bd`} right={<PoweredBy>JAROWINKLER_SIMILARITY · EDITDISTANCE</PoweredBy>}>
              <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-center">
                <div className="text-sm space-y-1 min-w-0">
                  <div><span className="muted">Ledger, normalized: </span><code>{d.names.GL_NORM}</code></div>
                  <div><span className="muted">Statement, normalized: </span><code>{d.names.BANK_NORM}</code></div>
                </div>
                <div className="flex gap-2">
                  <div className="card px-3 py-2 text-center"><div className="num text-xl font-bold" style={{ color: d.names.SIM >= d.rules.fuzzyThreshold ? 'var(--match)' : 'var(--break)' }}>{d.names.SIM}</div><div className="text-[11px] muted">similarity</div></div>
                  <div className="card px-3 py-2 text-center"><div className="num text-xl font-bold">{d.names.EDIT}</div><div className="text-[11px] muted">edits</div></div>
                </div>
              </div>
            </Card>
          )}

          {d.confirm && (
            <Card title="Trade confirmation" sub={d.confirm.FILE_NAME} right={<><PoweredBy>AI_EXTRACT</PoweredBy>
              <button className="btn btn-ai" onClick={reread} disabled={cf.busy}><ScanText className="w-4 h-4" aria-hidden />Re-read the PDF</button></>}>
              {cf.busy && <div className="mb-3"><Reasoning kind="confirm" /></div>}
              {cf.err && <div className="mb-3"><ErrorBox error={cf.err} /></div>}
              {cf.out && !cf.busy && <div className="mb-3 flex gap-2 items-center flex-wrap text-xs">{cf.out.source === 'sample' ? <SampleAiBadge /> : <SourceChip source="live" ms={cf.out.latencyMs} />}<span className="muted">Fields read again from the PDF{cf.out.source === 'sample' ? ' (replayed from a live run)' : ''}.</span></div>}
              <dl className="kv sm:grid-cols-[max-content_minmax(0,1fr)_max-content_minmax(0,1fr)]">
                {fields && Object.keys(CONFIRM_LABEL).map((k) => (
                  <div key={k} className="contents"><dt>{CONFIRM_LABEL[k]}</dt><dd className={`num ${k === 'net_settlement_amount' ? 'font-bold' : ''}`}>{fields[k] ?? '—'}</dd></div>
                ))}
              </dl>
              {confirmNet !== null && d.gl && d.bank && (
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  {[['Ledger', d.gl.AMOUNT], ['Statement', d.bank.AMOUNT], ['Confirm net', confirmNet]].map(([l, v]) => (
                    <div key={String(l)} className="rounded-lg p-2" style={{ background: Math.abs(Math.abs(Number(v)) - Math.abs(confirmNet)) < 0.01 ? 'var(--match-soft)' : 'var(--break-soft)' }}>
                      <div className="muted">{l}</div><div className="num font-bold text-sm">{amt(Math.abs(Number(v)))}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card title="Audit trail" sub="Every routing decision and action on this break">
            <ol className="relative border-l ml-2 space-y-3" style={{ borderColor: 'var(--border)' }}>
              {d.events.map((e, i) => (
                <li key={i} className="pl-4 relative">
                  <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full" style={{ background: e.ACTION === 'REASSIGNED' ? 'var(--amber)' : e.ACTION === 'OPENED' ? 'var(--break)' : 'var(--ink)' }} />
                  <div className="text-xs muted"><span className="num">{e.EVENT_TS}</span> · {e.ACTOR}</div>
                  <div className="text-sm"><strong>{nice(e.ACTION)}</strong>{e.TEAM_ID ? ` → ${TEAM_NAME[e.TEAM_ID] ?? e.TEAM_ID}` : ''}: {e.NOTE}</div>
                </li>
              ))}
            </ol>
          </Card>

          {d.similar.length > 0 && (
            <Card title="Similar resolved breaks" sub="Same counterparty first, then same type">
              <ul className="md:hidden divide-y text-sm" style={{ borderColor: 'var(--border)' }}>
                {d.similar.map((s) => (
                  <li key={s.BREAK_ID} className="py-2" style={{ borderColor: 'var(--border)' }}>
                    <div className="flex justify-between gap-3"><span className="font-semibold min-w-0">{s.COUNTERPARTY}</span><span className="num text-xs muted shrink-0">{s.CLOSED_DATE}</span></div>
                    <div className="text-xs text-2">{s.BREAK_TYPE} · <span className="mono">{s.RESOLUTION_CODE}</span></div>
                    <div className="mono text-[11px] muted break-all">{s.BREAK_ID}</div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block overflow-x-auto relative">
                <table className="data-table min-w-[560px]">
                  <thead><tr><th>Break</th><th>Counterparty</th><th>Type</th><th>Resolution</th><th>Closed</th></tr></thead>
                  <tbody>{d.similar.map((s) => <tr key={s.BREAK_ID}><td className="mono text-xs">{s.BREAK_ID}</td><td>{s.COUNTERPARTY}</td><td className="text-xs">{s.BREAK_TYPE}</td><td className="mono text-xs">{s.RESOLUTION_CODE}</td><td className="num text-xs">{s.CLOSED_DATE}</td></tr>)}</tbody>
                </table>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-5 min-w-0 xl:sticky xl:top-32">
          <Card title="Root cause and suggested fix" right={<PoweredBy>AI_COMPLETE</PoweredBy>}>
            {!ex.out && !ex.busy && (
              <button className="btn btn-ai w-full justify-center" onClick={explain}><Sparkles className="w-4 h-4" aria-hidden />Explain this break</button>
            )}
            {ex.busy && <Reasoning kind="explain" />}
            {ex.err && <ErrorBox error={ex.err} />}
            {ex.out && !ex.busy && (
              <div className="ai-panel fade-up space-y-3 text-sm">
                <div className="flex items-center gap-2 flex-wrap">{ex.out.source === 'sample' ? <SampleAiBadge /> : <SourceChip source="live" ms={ex.out.latencyMs} />}
                  <Tag tone="ink">Confidence: {ex.out.confidence}</Tag></div>
                <div><div className="eyebrow mb-1">Root cause</div><p className="leading-relaxed">{ex.out.root_cause}</p></div>
                <div><div className="eyebrow mb-1">Suggested fix</div><p className="leading-relaxed">{ex.out.suggested_fix}</p></div>
                <div className="text-xs"><span className="muted">Suggested code </span><code>{ex.out.resolution_code}</code></div>
                <p className="text-[11px] muted">A suggestion only. Nothing changes until an analyst accepts it below.</p>
              </div>
            )}
          </Card>
          <Actions d={d} suggestion={ex.out} onDone={onChange} disabled={!open} />
        </div>
      </div>
    </div>
  );
}

function Actions({ d, suggestion, onDone, disabled }: { d: BreakDetail; suggestion?: Explanation; onDone: () => void; disabled: boolean }) {
  const [tab, setTab] = useState<'fix' | 'reassign' | 'writeoff'>('fix');
  const [code, setCode] = useState<string>('');
  const [note, setNote] = useState('');
  const [team, setTeam] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const effectiveCode = code || (suggestion && (RESOLUTION_CODES as readonly string[]).includes(suggestion.resolution_code) ? suggestion.resolution_code : '');

  const submit = async () => {
    setBusy(true); setMsg(undefined);
    try {
      if (tab === 'fix') await sendAction(d.brk.BREAK_ID, { action: 'ACCEPT_FIX', code: effectiveCode, note: note || suggestion?.suggested_fix || '' });
      else if (tab === 'reassign') await sendAction(d.brk.BREAK_ID, { action: 'REASSIGN', team, note });
      else await sendAction(d.brk.BREAK_ID, { action: 'WRITE_OFF', reason: note });
      setMsg({ ok: true, text: tab === 'fix' ? 'Fix accepted and the break is resolved.' : tab === 'reassign' ? `Reassigned to ${TEAM_NAME[team]}.` : 'Written off.' });
      setNote(''); onDone();
    } catch (e) { setMsg({ ok: false, text: String((e as Error).message) }); }
    finally { setBusy(false); }
  };

  return (
    <Card title="Decision" sub={disabled ? `This break is ${nice(d.brk.STATUS).toLowerCase()}${d.brk.RESOLUTION_CODE ? ` (${d.brk.RESOLUTION_CODE})` : ''}.` : 'An analyst approves every change'}>
      <div className="seg mb-3" role="group" aria-label="Action">
        {([['fix', 'Accept fix'], ['reassign', 'Reassign'], ['writeoff', 'Write off']] as const).map(([k, l]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => { setTab(k); setMsg(undefined); }} disabled={disabled} style={{ fontFamily: 'var(--font-ui)' }}>{l}</button>
        ))}
      </div>
      <div className="space-y-3">
        {tab === 'fix' && (
          <label className="block text-sm"><span className="font-semibold">Resolution code</span>
            <select className="field mt-1" value={effectiveCode} onChange={(e) => setCode(e.target.value)} disabled={disabled}>
              <option value="">Choose a code{suggestion ? '' : ' (or explain the break first)'}</option>
              {RESOLUTION_CODES.map((c) => <option key={c} value={c}>{c}{suggestion?.resolution_code === c ? ' (suggested)' : ''}</option>)}
            </select></label>
        )}
        {tab === 'reassign' && (
          <label className="block text-sm"><span className="font-semibold">New owner</span>
            <select className="field mt-1" value={team} onChange={(e) => setTeam(e.target.value)} disabled={disabled}>
              <option value="">Choose a team</option>{TEAM_IDS.filter((t) => t !== d.brk.TEAM_ID).map((t) => <option key={t} value={t}>{TEAM_NAME[t]}</option>)}
            </select></label>
        )}
        {tab === 'writeoff' && <p className="text-xs muted">Write-offs up to {usd(d.writeOffLimitUsd)} are allowed here; larger amounts need a controller.</p>}
        <label className="block text-sm"><span className="font-semibold">{tab === 'writeoff' ? 'Reason' : 'Note'}</span>
          <textarea className="field mt-1" rows={3} value={note} onChange={(e) => setNote(e.target.value)} disabled={disabled} maxLength={1000}
            placeholder={tab === 'fix' ? 'Optional. Defaults to the suggested fix.' : tab === 'reassign' ? 'Why this team?' : 'Why the difference can be written off'} /></label>
        <button className="btn btn-primary w-full justify-center" onClick={submit} disabled={disabled || busy}>
          <FileText className="w-4 h-4" aria-hidden />{tab === 'fix' ? 'Accept fix' : tab === 'reassign' ? 'Reassign' : 'Write off'}
        </button>
        {msg && <div role="status" className="text-sm" style={{ color: msg.ok ? 'var(--match)' : 'var(--break)' }}>{msg.text}</div>}
      </div>
    </Card>
  );
}
