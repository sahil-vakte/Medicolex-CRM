import Link from 'next/link';
import { all } from '@/lib/db';
import { requireSolicitor } from '@/lib/auth';
import { PageHeader, StatusBadge, Badge, Empty, Flash } from '@/components/ui';
import { fmtDate, money, todayLocal } from '@/lib/util';

export default async function SolicitorInvoices({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireSolicitor();
  const sp = await searchParams;
  const today = todayLocal();
  let rows = all<{ id: number; number: string; issue_date: string; due_date: string | null; terms: string; total_pence: number; paid_pence: number; credited_pence: number; status: string; refs: string }>(
    `SELECT i.*, (SELECT GROUP_CONCAT(DISTINCT c.reference) FROM invoice_lines l JOIN cases c ON c.id = l.case_id WHERE l.invoice_id = i.id) AS refs FROM invoices i WHERE i.firm_id = ? ORDER BY i.id DESC`, [u.firm_id]);
  if (sp.filter === 'overdue') rows = rows.filter((r) => ['issued', 'part_paid'].includes(r.status) && r.due_date && r.due_date < today);
  if (sp.filter === 'open') rows = rows.filter((r) => ['issued', 'part_paid'].includes(r.status));
  return (
    <>
      <PageHeader title="Invoices" subtitle="Pay by card or bank transfer. Deferred invoices fall due when you mark the claim as settled." />
      <Flash sp={sp} />
      <div className="mb-4 flex gap-2 text-sm">
        {[['', 'All'], ['open', 'Unpaid'], ['overdue', 'Overdue']].map(([k, l]) => <Link key={k} href={`/solicitor/invoices${k ? '?filter=' + k : ''}`} className={`btn btn-sm ${sp.filter === k || (!sp.filter && !k) ? 'border-brand-600 text-brand-700' : ''}`}>{l}</Link>)}
      </div>
      {!rows.length ? <Empty>No invoices.</Empty> : (
        <div className="card overflow-x-auto"><table className="tbl">
          <thead><tr><th>Invoice</th><th>Cases</th><th>Issued</th><th>Due</th><th>Total</th><th>Balance</th><th>Status</th></tr></thead>
          <tbody>{rows.map((r) => {
            const bal = r.total_pence - r.paid_pence - r.credited_pence;
            const overdue = ['issued', 'part_paid'].includes(r.status) && r.due_date && r.due_date < today;
            return <tr key={r.id}><td><Link className="link font-medium" href={`/solicitor/invoices/${r.id}`}>{r.number}</Link></td><td className="text-xs">{r.refs}</td><td>{fmtDate(r.issue_date)}</td>
              <td>{r.due_date ? fmtDate(r.due_date) : <Badge tone="purple">On settlement</Badge>}{overdue && <div><Badge tone="red">Overdue</Badge></div>}</td><td>{money(r.total_pence)}</td><td className="font-medium">{money(bal)}</td><td><StatusBadge status={r.status} /></td></tr>;
          })}</tbody>
        </table></div>
      )}
    </>
  );
}
