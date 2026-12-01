'use client';

import { AskPanel } from '@/components/AskPanel';
import { Card, PoweredBy } from '@/components/ui';

export default function AskPage() {
  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <div className="eyebrow">Ask</div>
        <h1 className="page-title">Ask the exception queue</h1>
        <p className="text-sm text-2 mt-1">A Cortex Agent answers with SQL that Cortex Analyst writes against the <code>BREAKS_SV</code> semantic view: open breaks with owner, age and SLA, plus resolved breaks with their resolution codes.</p>
      </div>
      <Card title="Question" right={<PoweredBy>Cortex Agents</PoweredBy>}><AskPanel /></Card>
    </div>
  );
}
