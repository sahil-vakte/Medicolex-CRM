import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { REQUEST_TYPES } from '@/lib/cases';
import { PageHeader, Card, Empty, StatusBadge, Flash } from '@/components/ui';
import RequestDecision from '@/components/RequestDecision';
import { fmtUtc, money } from '@/lib/util';

export default async function Requests({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const rows = all<{ id: number; case_id: number; type: string; body: string; status: string; fee_pence: number; created_at: string; reference: string; firm: string; who: string }>(`
    SELECT p.*, c.reference, f.name AS firm, u.name AS who FROM post_requests p JOIN cases c ON c.id = p.case_id JOIN firms f ON f.id = c.firm_id LEFT JOIN users u ON u.id = p.raised_by ORDER BY p.status = 'submitted' DESC, p.id DESC`);
  return (
    <>
      <PageHeader title="Post-report requests" subtitle="Part 35 questions, factual-accuracy amendments, addenda and re-examinations. Check each, price it, then pass it to the expert." />
      <Flash sp={sp} />
      {!rows.length ? <Empty>No requests.</Empty> : <div className="space-y-4">{rows.map((r) => (
        <Card key={r.id} title={<span><Link className="link" href={`/admin/cases/${r.case_id}?tab=requests`}>{r.reference}</Link> · {REQUEST_TYPES[r.type]} <StatusBadge status={r.status} /></span>} actions={<span className="text-xs text-slate-500">{r.firm} · {r.who} · {fmtUtc(r.created_at)}</span>}>
          <p className="whitespace-pre-wrap text-sm">{r.body}</p>
          {r.fee_pence > 0 && <p className="mt-1 text-xs text-slate-500">Fee {money(r.fee_pence)}</p>}
          {r.status === 'submitted' && <RequestDecision id={r.id} type={r.type} back="/admin/requests" />}
        </Card>))}</div>}
    </>
  );
}
