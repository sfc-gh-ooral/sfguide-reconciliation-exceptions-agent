// Checks shared by both data sources, so Sample mode refuses the same actions Live mode does.
import { type BreakAction, type BreakDetail, RESOLUTION_CODES, TEAM_IDS } from '@/lib/types';

export function checkAction(a: BreakAction, d: Pick<BreakDetail, 'brk' | 'writeOffLimitUsd'>): string | null {
  if (d.brk.STATUS !== 'OPEN') return 'This break is already closed.';
  if (a.action === 'ACCEPT_FIX' && !(RESOLUTION_CODES as readonly string[]).includes(a.code)) return 'Pick a resolution code.';
  if (a.action === 'REASSIGN') {
    if (!(TEAM_IDS as readonly string[]).includes(a.team)) return 'Pick a team.';
    if (a.team === d.brk.TEAM_ID) return 'The break is already with that team.';
    if (a.note.trim().length < 5) return 'Say why you are reassigning it.';
  }
  if (a.action === 'WRITE_OFF') {
    if (a.reason.trim().length < 10) return 'A write-off needs a reason of at least 10 characters.';
    if (d.brk.AMOUNT_USD > d.writeOffLimitUsd) return `Write-offs above ${d.writeOffLimitUsd.toLocaleString('en-US')} USD need a controller; this break is ${d.brk.AMOUNT_USD.toLocaleString('en-US')} USD.`;
  }
  return null;
}

