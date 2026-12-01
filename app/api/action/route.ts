import { actOnBreak } from '@/lib/live-data';
import type { BreakAction } from '@/lib/types';
import { BREAK_ID, bad, live } from '../_shared';
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  if (typeof b.id !== 'string' || !BREAK_ID.test(b.id)) return bad('Unknown break');
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  let a: BreakAction;
  if (b.action === 'ACCEPT_FIX') a = { action: 'ACCEPT_FIX', code: s(b.code), note: s(b.note) };
  else if (b.action === 'REASSIGN') a = { action: 'REASSIGN', team: s(b.team), note: s(b.note) };
  else if (b.action === 'WRITE_OFF') a = { action: 'WRITE_OFF', reason: s(b.reason) };
  else return bad('Unknown action');
  return live(async () => { await actOnBreak(b.id, a); return { ok: true }; });
}
