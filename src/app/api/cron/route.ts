import { NextResponse } from 'next/server';
import { runAllJobs } from '@/lib/jobs';

/** Call every 15 minutes: curl "http://localhost:3000/api/cron?key=CRON_SECRET" */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get('key') !== (process.env.CRON_SECRET || 'local-cron-secret')) return new NextResponse('Forbidden', { status: 403 });
  const result = await runAllJobs({ forceMonthly: url.searchParams.get('monthly') === '1' });
  return NextResponse.json({ ok: true, result });
}
