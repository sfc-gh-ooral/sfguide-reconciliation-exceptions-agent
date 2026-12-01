import { runDailyTask } from '@/lib/live-data';
import { live } from '../_shared';
export const POST = () => live(runDailyTask);
