import Link from 'next/link';
import { all } from '@/lib/db';
import { STAFF_ROLES, type User } from '@/lib/auth';
import { fmtUtc } from '@/lib/util';
import { Empty, Badge } from './ui';

export default function ThreadList({ user, hrefFor }: { user: User; hrefFor: (caseId: number, type: string) => string }) {
  const scope = STAFF_ROLES.includes(user.role) ? `1=1`
    : user.role === 'doctor' ? `t.type = 'doctor' AND c.doctor_id = ${Number(user.id)}`
    : user.role === 'firm_admin' ? `t.type = 'solicitor' AND c.firm_id = ${Number(user.firm_id)}`
    : `t.type = 'solicitor' AND c.firm_id = ${Number(user.firm_id)} AND (c.fee_earner_id = ${Number(user.id)} OR c.shared_with_firm = 1)`;
  const rows = all<{ thread_id: number; type: string; case_id: number; reference: string; first_name: string; last_name: string; last_id: number; last_body: string; last_at: string; last_sender: string | null; unread: number }>(`
    SELECT t.id AS thread_id, t.type, c.id AS case_id, c.reference, cl.first_name, cl.last_name,
      m.id AS last_id, m.body AS last_body, m.created_at AS last_at, u.name AS last_sender,
      (SELECT COUNT(*) FROM messages m2 WHERE m2.thread_id = t.id AND m2.id > IFNULL(r.last_read_id,0) AND IFNULL(m2.sender_id,0) != ?) AS unread
    FROM threads t JOIN cases c ON c.id = t.case_id JOIN claimants cl ON cl.id = c.claimant_id
    JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE thread_id = t.id)
    LEFT JOIN users u ON u.id = m.sender_id
    LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_id = ?
    WHERE ${scope} ORDER BY m.id DESC LIMIT 200`, [user.id, user.id]);
  if (!rows.length) return <Empty>No conversations yet.</Empty>;
  return (
    <div className="card divide-y divide-slate-100">
      {rows.map((r) => (
        <Link key={r.thread_id} href={hrefFor(r.case_id, r.type)} className={`flex items-start justify-between gap-4 px-5 py-3 no-underline hover:bg-slate-50 ${r.unread ? 'bg-brand-50/50' : ''}`}>
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900">{r.reference} · {r.first_name} {r.last_name} {STAFF_ROLES.includes(user.role) && <Badge tone={r.type === 'doctor' ? 'purple' : 'blue'}>{r.type === 'doctor' ? 'Expert thread' : 'Solicitor thread'}</Badge>}</div>
            <div className="truncate text-sm text-slate-600">{r.last_sender ? `${r.last_sender}: ` : ''}{r.last_body}</div>
          </div>
          <div className="shrink-0 text-right text-xs text-slate-400">{fmtUtc(r.last_at)}{r.unread > 0 && <div><Badge tone="red">{r.unread} new</Badge></div>}</div>
        </Link>
      ))}
    </div>
  );
}
