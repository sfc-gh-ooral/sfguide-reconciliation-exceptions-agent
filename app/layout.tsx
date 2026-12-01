import type { Metadata } from 'next';
import { Figtree, Red_Hat_Mono } from 'next/font/google';
import './globals.css';
import Shell from '@/components/Shell';

const figtree = Figtree({ subsets: ['latin'], variable: '--font-figtree', display: 'swap' });
const rhmono = Red_Hat_Mono({ subsets: ['latin'], variable: '--font-rhmono', display: 'swap' });

export const metadata: Metadata = {
  title: 'Reconciliation and Exceptions Agent: Snowflake example',
  description: 'Match ledger, bank and custodian records, explain every break from the supporting documents, and route what remains. Synthetic data.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${figtree.variable} ${rhmono.variable}`}>
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
