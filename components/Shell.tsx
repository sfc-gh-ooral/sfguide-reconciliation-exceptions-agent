'use client';

// App frame: brand, statement date, Sample/Live switch, tab navigation and the disclaimer.
import { Bot, GitCompareArrows, Inbox, LayoutDashboard } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Mark } from '@/components/Mark';
import { ModeChip } from '@/components/ModeChip';
import { HOSTED_EXAMPLE } from '@/lib/hosted';

const NAV = [
  { href: '/', label: 'Overview', icon: LayoutDashboard },
  { href: '/matching', label: 'Matching', icon: GitCompareArrows },
  { href: '/queue', label: 'Exception queue', icon: Inbox },
  { href: '/ask', label: 'Ask', icon: Bot },
];

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const active = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href) || (href === '/queue' && pathname.startsWith('/break')));
  return (
    <div className="min-h-screen flex flex-col">
      {HOSTED_EXAMPLE && (
        <div role="note" className="px-4 md:px-8 py-2 text-xs border-b" style={{ background: 'var(--sample-soft)', borderColor: 'var(--border)', color: 'var(--text-2)' }}>
          <strong style={{ color: 'var(--text)' }}>Sample data mode.</strong> Runs in your browser on synthetic data captured from a live run; no Snowflake account needed. AI output is a scripted sample, not live Cortex output.{' '}
          <a href="https://github.com/sfc-gh-ooral/sfguide-reconciliation-exceptions-agent" className="underline underline-offset-2">Run it in your own account</a>
        </div>
      )}
      <header className="topband sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-4 md:px-8 pt-3 flex items-center gap-3">
          <Link href="/" className="flex items-center gap-3 no-underline min-w-0" aria-label="Reconciliation and Exceptions Agent, overview">
            <Mark size={34} />
            <div className="min-w-0">
              <div className="text-[15px] font-extrabold leading-tight tracking-tight truncate">Reconciliation and Exceptions Agent</div>
              <div className="text-xs muted truncate">Corriden Bank · cash and custody · statement date <span className="num">Mon 2 Nov 2026</span></div>
            </div>
          </Link>
          <div className="ml-auto shrink-0"><ModeChip /></div>
        </div>
        <nav className="max-w-[1360px] mx-auto px-2 md:px-6 mt-1 tabs" aria-label="Main navigation">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className="tab" aria-current={active(href) ? 'page' : undefined}>
              <Icon className="w-4 h-4" aria-hidden />{label}
            </Link>
          ))}
        </nav>
      </header>
      <main key={pathname} className="fade-up flex-1 w-full max-w-[1360px] mx-auto px-4 md:px-8 py-6">{children}</main>
      <footer className="border-t text-[11px] muted" style={{ borderColor: 'var(--border)' }}>
        <div className="max-w-[1360px] mx-auto px-4 md:px-8 py-4 leading-relaxed">
          Synthetic data and illustrative logic. Not an accounting system of record, and not accounting, audit or regulatory advice.
          Suggested fixes need human approval. Results describe this synthetic data set only.
        </div>
      </footer>
    </div>
  );
}
