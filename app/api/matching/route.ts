import { getMatching, rerunMatching } from '@/lib/live-data';
import { RULE_CHOICES } from '@/lib/types';
import { bad, live } from '../_shared';
export const GET = () => live(getMatching);
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const t = Number(b.amountTolerance), w = Number(b.dateWindowBd), f = Number(b.fuzzyThreshold);
  if (!(RULE_CHOICES.amountTolerance as readonly number[]).includes(t) || !(RULE_CHOICES.dateWindowBd as readonly number[]).includes(w)
    || !(RULE_CHOICES.fuzzyThreshold as readonly number[]).includes(f)) return bad('Unsupported tolerance values');
  return live(() => rerunMatching({ amountTolerance: t, dateWindowBd: w, fuzzyThreshold: f }));
}
