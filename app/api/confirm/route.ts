import type { NextRequest } from 'next/server';
import { rereadConfirm } from '@/lib/live-data';
import { BREAK_ID, bad, live } from '../_shared';
export function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!BREAK_ID.test(id)) return bad('Unknown break');
  return live(() => rereadConfirm(id));
}
