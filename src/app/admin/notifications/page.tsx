import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Badge, Pager } from '@/components/ui';
import { fmtUtc } from '@/lib/util';

export default async function Outbox({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const where = ['1=1']; const p: unknown[] = [];
  if (sp.channel) { where.push('n.channel = ?'); p.push(sp.channel); } else where.push(`n.channel != 'in_app'`);
  if (sp.q) { where.push('(n.to_address LIKE ? OR n.subject LIKE ? OR n.body LIKE ?)'); p.push(`%${sp.q}%`, `%${sp.q}%`, `%${sp.q}%`); }
  const page = Math.max(1, Number(sp.page) || 1);
  const total = all<{ n: number }>(`SELECT COUNT(*) n FROM notifications n WHERE ${where.join(' AND ')}`, p)[0].n;
  const rows = all<{ id: number; channel: string; to_address: string | null; template: string; subject: string | null; body: string; link: string | null; status: string; created_at: string; case_id: number | null; reference: string | null }>(
    `SELECT n.*, c.reference FROM notifications n LEFT JOIN cases c ON c.id = n.case_id WHERE ${where.join(' AND ')} ORDER BY n.id DESC LIMIT 50 OFFSET ?`, [...p, (page - 1) * 50]);
  const app = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  return (
    <>
      <PageHeader title="Notification outbox" subtitle={`Every email and SMS is logged here. Without SMTP/Twilio configured, messages are stored here only (status "logged"), so you can test the full flow locally, including sign-in codes and patient links.`} />
      <form className="mb-4 flex gap-2">
        <select name="channel" defaultValue={sp.channel || ''} className="input max-w-[180px]"><option value="">Email and SMS</option><option value="email">Email</option><option value="sms">SMS</option><option value="in_app">In-app</option></select>
        <input name="q" defaultValue={sp.q} placeholder="Search recipient or text" className="input max-w-xs" /><button className="btn">Filter</button>
      </form>
      <div className="card divide-y divide-slate-100">
        {rows.map((r) => (
          <details key={r.id} className="px-5 py-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
              <Badge tone={r.channel === 'sms' ? 'purple' : r.channel === 'email' ? 'blue' : 'grey'}>{r.channel}</Badge>
              <span className="font-medium">{r.subject || r.body.slice(0, 60)}</span>
              <span className="text-slate-500">→ {r.to_address || 'in-app'}</span>
              {r.reference && <Link href={`/admin/cases/${r.case_id}`} className="link text-xs">{r.reference}</Link>}
              <Badge tone={r.status === 'sent' ? 'green' : r.status === 'failed' ? 'red' : 'grey'}>{r.status}</Badge>
              <span className="ml-auto text-xs text-slate-400">{fmtUtc(r.created_at)}</span>
            </summary>
            <pre className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-3 text-xs text-slate-700">{r.body}{r.link ? `\n\n${app}${r.link}` : ''}</pre>
          </details>
        ))}
      </div>
      <Pager page={page} pages={Math.ceil(total / 50)} base={`/admin/notifications?${new URLSearchParams(Object.entries(sp).filter(([k]) => k !== 'page')).toString()}`} />
    </>
  );
}
