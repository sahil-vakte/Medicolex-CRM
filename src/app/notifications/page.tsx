import Link from 'next/link';
import RoleShell from '@/components/RoleShell';
import { PageHeader, Empty } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { all, run } from '@/lib/db';
import { fmtUtc, nowUtc } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const u = await requireUser();
  const rows = all<{ id: number; subject: string; body: string; link: string | null; read_at: string | null; created_at: string }>(
    `SELECT * FROM notifications WHERE user_id = ? AND channel = 'in_app' ORDER BY id DESC LIMIT 200`, [u.id]);
  run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND channel = 'in_app' AND read_at IS NULL`, [nowUtc(), u.id]);
  return (
    <RoleShell user={u}>
      <PageHeader title="Notifications" />
      {!rows.length ? <Empty>No notifications yet.</Empty> : (
        <div className="card divide-y divide-slate-100">
          {rows.map((r) => (
            <div key={r.id} className={`flex items-start justify-between gap-4 px-5 py-3 ${r.read_at ? '' : 'bg-brand-50/50'}`}>
              <div>
                <div className="text-sm font-medium text-slate-900">{r.subject}</div>
                <div className="text-sm text-slate-600">{r.body}</div>
                <div className="mt-1 text-xs text-slate-400">{fmtUtc(r.created_at)}</div>
              </div>
              {r.link && <Link href={r.link.split('#')[0]} className="btn btn-sm">Open</Link>}
            </div>
          ))}
        </div>
      )}
    </RoleShell>
  );
}
