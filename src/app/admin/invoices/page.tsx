import { appPath } from '@/lib/app-path';
import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, StatusBadge, Badge, Flash, Empty } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { monthlyInvoicingAction } from '@/lib/admin-actions';
import { fmtDate, money, todayLocal, daysBetween } from '@/lib/util';

export default async function Invoices({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const today = todayLocal();
  const where = ['1=1']; const p: unknown[] = [];
  if (sp.firm) { where.push('i.firm_id = ?'); p.push(Number(sp.firm)); }
  if (sp.status === 'open') where.push(`i.status IN ('issued','part_paid')`);
  else if (sp.status === 'overdue') { where.push(`i.status IN ('issued','part_paid') AND i.due_date < ?`); p.push(today); }
  else if (sp.status === 'deferred') where.push(`i.status IN ('issued','part_paid') AND i.due_date IS NULL`);
  else if (sp.status) { where.push('i.status = ?'); p.push(sp.status); }
  const rows = all<{ id: number; number: string; firm: string; issue_date: string; due_date: string | null; terms: string; total_pence: number; paid_pence: number; credited_pence: number; status: string; chasers_paused: number; refs: string }>(`
    SELECT i.*, f.name AS firm, (SELECT GROUP_CONCAT(DISTINCT c.reference) FROM invoice_lines l JOIN cases c ON c.id = l.case_id WHERE l.invoice_id = i.id) AS refs FROM invoices i JOIN firms f ON f.id = i.firm_id WHERE ${where.join(' AND ')} ORDER BY i.id DESC`, p);
  const pending = all<{ n: number }>(`SELECT COUNT(*) n FROM charges ch JOIN firms f ON f.id = ch.firm_id WHERE ch.invoice_id IS NULL AND f.invoice_mode = 'monthly'`)[0].n;
  return (
    <>
      <PageHeader title="Invoices" actions={<><a className="btn" href={appPath("/api/export/invoices")}>Export invoices CSV</a><a className="btn" href={appPath("/api/export/payments")}>Export payments CSV</a>
        <form action={monthlyInvoicingAction}><SubmitButton className="btn" confirm="Raise monthly invoices now for all monthly-billing firms?">Run monthly invoicing ({pending} charge{pending === 1 ? '' : 's'} pending)</SubmitButton></form></>} />
      <Flash sp={sp} />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {[['', 'All'], ['open', 'Unpaid'], ['overdue', 'Overdue'], ['deferred', 'Deferred (awaiting settlement)'], ['paid', 'Paid'], ['void', 'Void']].map(([k, l]) => <Link key={k} href={`/admin/invoices${k ? '?status=' + k : ''}`} className={`btn btn-sm ${sp.status === k || (!sp.status && !k) ? 'border-brand-600 text-brand-700' : ''}`}>{l}</Link>)}
      </div>
      {!rows.length ? <Empty>No invoices.</Empty> : (
        <div className="card overflow-x-auto"><table className="tbl">
          <thead><tr><th>Invoice</th><th>Firm</th><th>Cases</th><th>Issued</th><th>Due</th><th>Total</th><th>Balance</th><th>Status</th></tr></thead>
          <tbody>{rows.map((r) => {
            const bal = r.total_pence - r.paid_pence - r.credited_pence;
            const od = ['issued', 'part_paid'].includes(r.status) && r.due_date && r.due_date < today ? daysBetween(r.due_date, today) : 0;
            return <tr key={r.id}><td><Link className="link font-medium" href={`/admin/invoices/${r.id}`}>{r.number}</Link>{r.chasers_paused ? <div><Badge>Chasers paused</Badge></div> : null}</td><td className="text-xs">{r.firm}</td><td className="text-xs">{r.refs}</td><td>{fmtDate(r.issue_date)}</td>
              <td>{r.due_date ? fmtDate(r.due_date) : <Badge tone="purple">On settlement</Badge>}{od > 0 && <div><Badge tone="red">{od} days overdue</Badge></div>}</td><td>{money(r.total_pence)}</td><td className="font-medium">{money(bal)}</td><td><StatusBadge status={r.status} /></td></tr>;
          })}</tbody>
        </table></div>
      )}
    </>
  );
}
