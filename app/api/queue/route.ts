import { getQueue } from '@/lib/live-data';
import { live } from '../_shared';
export const GET = () => live(getQueue);
