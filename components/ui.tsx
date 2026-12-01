'use client';

// Shared UI pieces: cards, KPI tiles, pills, skeletons, amounts and a tiny markdown renderer for AI text.
import { Bot, Sparkles, Timer } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Source } from '@/lib/types';

export const money = (x: number): string => {
  if (x < 0) return `−${money(-x)}`;
  return x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}K` : `$${Math.round(x)}`;
};
export const amt = (x: number, ccy?: string) => `${x < 0 ? '−' : ''}${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${ccy ? ` ${ccy}` : ''}`;
export const usd = (x: number) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const nice = (code: string) => code.replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase()).replace(/\bgl\b/i, 'GL').replace(/\bfx\b/i, 'FX');
export const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

export function Card({ title, right, children, className = '', sub }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; sub?: ReactNode }) {
  return (
    <section className={`card p-4 md:p-5 ${className}`}>
      {(title || right) && (
        <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
          <div className="min-w-0">{title && <h2 className="text-[15px] font-bold">{title}</h2>}{sub && <div className="text-xs muted mt-0.5">{sub}</div>}</div>
          {right && <div className="flex items-center gap-2 flex-wrap">{right}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'good' | 'bad' | 'warn' }) {
  return (
    <div className={`card kpi ${tone ?? ''} p-4 pl-5`}>
      <div className="eyebrow mb-1">{label}</div>
      <div className="num text-[26px] font-bold tabular tracking-tight">{value}</div>
      {sub && <div className="text-xs muted mt-1">{sub}</div>}
    </div>
  );
}

function Pill({ children, color, bg, title }: { children: ReactNode; color: string; bg: string; title?: string }) {
  return (
    <span title={title} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold max-w-full" style={{ color, background: bg }}>
      {children}
    </span>
  );
}

/** Names the Snowflake capability behind a component. */
export function PoweredBy({ children }: { children: ReactNode }) {
  return <Pill color="var(--ink)" bg="var(--ink-soft)"><Sparkles className="w-3 h-3 shrink-0" aria-hidden /><span>Powered by {children}</span></Pill>;
}

export function SampleAiBadge() {
  return <Pill color="var(--amber)" bg="var(--amber-soft)" title="Scripted output in Sample mode, not live Cortex output"><Bot className="w-3 h-3" aria-hidden />Sample AI response</Pill>;
}

/** Where a widget's data came from: queried just now (Live) or the bundled live capture (Sample). */
export function SourceChip({ ms, source }: { ms?: number; source?: Source }) {
  if (!source) return null;
  const live = source === 'live';
  return (
    <Pill color={live ? 'var(--match)' : 'var(--text-2)'} bg={live ? 'var(--match-soft)' : 'var(--surface-2)'}
      title={live ? 'From Snowflake just now' : 'Bundled rows captured from a live run'}>
      <Timer className="w-3 h-3" aria-hidden />{live ? (ms ? `${(ms / 1000).toFixed(1)} s · live` : 'live') : 'captured sample'}
    </Pill>
  );
}

export type Tone = 'neutral' | 'break' | 'warn' | 'match' | 'ink';
export function Tag({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  const m: Record<Tone, [string, string]> = { neutral: ['var(--text-2)', 'var(--surface-2)'], break: ['var(--break)', 'var(--break-soft)'],
    warn: ['var(--amber)', 'var(--amber-soft)'], match: ['var(--match)', 'var(--match-soft)'], ink: ['var(--ink)', 'var(--ink-soft)'] };
  return <Pill color={m[tone][0]} bg={m[tone][1]}>{children}</Pill>;
}
export const slaTone = (s: string): Tone => (s === 'Breached' ? 'break' : s === 'Due today' ? 'warn' : s === 'Closed' ? 'neutral' : 'match');

export function ErrorBox({ error }: { error: string }) {
  return <div role="alert" className="card p-4 text-sm" style={{ borderColor: 'var(--break)', color: 'var(--break)' }}><strong>Live call failed.</strong> {error}</div>;
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-3" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-20" />)}</div>;
}

// Minimal markdown: headings by bold, lists, tables, bold/italic. Text is escaped by React.
function inline(s: string, key: number): ReactNode {
  // Italics need a word boundary, so identifiers like BROKEN_PROMISES_NOV stay intact.
  const parts = s.split(/(\*\*[^*]+\*\*|(?<![\w])_[^_\s][^_]*_(?![\w])|(?<![\w*])\*[^*\s][^*]*\*(?![\w*]))/g).filter(Boolean);
  return <span key={key}>{parts.map((p, i) =>
    p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong>
      : (p.startsWith('_') && p.endsWith('_')) || (p.startsWith('*') && p.endsWith('*')) ? <em key={i}>{p.slice(1, -1)}</em>
        : p)}</span>;
}
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim())); i++; }
      const body = rows.filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
      out.push(<table key={k++}><thead><tr>{body[0].map((c, j) => <th key={j}>{inline(c, j)}</th>)}</tr></thead>
        <tbody>{body.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c, j)}</td>)}</tr>)}</tbody></table>);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '')); i++; }
      const li = items.map((t, j) => <li key={j}>{inline(t, j)}</li>);
      out.push(ordered ? <ol key={k++}>{li}</ol> : <ul key={k++}>{li}</ul>);
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { i++; continue; } // horizontal rule
    if (/^#{1,4}\s/.test(l)) { out.push(<p key={k++}><strong>{inline(l.replace(/^#+\s/, '').replace(/\*\*/g, ''), 0)}</strong></p>); i++; continue; }
    if (l.trim()) out.push(<p key={k++}>{inline(l, 0)}</p>);
    i++;
  }
  return <div className="prose-ai text-sm leading-relaxed">{out}</div>;
}

