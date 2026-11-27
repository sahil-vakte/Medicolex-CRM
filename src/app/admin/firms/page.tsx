import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, StatusBadge, Flash } from '@/components/ui';
import { money, fmtUtc } from '@/lib/util';

export default async function Firms({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const rows = all<{ id: number; name: string; sra_number: string; status: string; payment_terms: string; invoice_mode: string; cases: number; owed: number; created_at: string }>(`
    SELECT f.*, (SELECT COUNT(*) FROM cases c WHERE c.firm_id = f.id) AS cases,
      (SELECT COALESCE(SUM(total_pence - credited_pence - paid_pence),0) FROM invoices i WHERE i.firm_id = f.id AND i.status IN ('issued','part_paid')) AS owed
    FROM firms f ORDER BY f.status = 'pending' DESC, f.name`);
  return (
    <>
      <PageHeader title="Solicitor firms" subtitle="Approve new firms, set payment terms and firm-specific prices." />
      <Flash sp={sp} />
      <div className="card overflow-x-auto"><table className="tbl">
        <thead><tr><th>Firm</th><th>SRA</th><th>Status</th><th>Terms</th><th>Invoicing</th><th>Cases</th><th>Owed</th><th>Registered</th></tr></thead>
        <tbody>{rows.map((f) => <tr key={f.id}><td><Link className="link font-medium" href={`/admin/firms/${f.id}`}>{f.name}</Link></td><td>{f.sra_number}</td><td><StatusBadge status={f.status} /></td><td>{f.payment_terms === 'deferred' ? 'Deferred' : 'On delivery'}</td><td>{f.invoice_mode === 'monthly' ? 'Monthly' : 'Per report'}</td><td>{f.cases}</td><td>{money(f.owed)}</td><td className="text-xs">{fmtUtc(f.created_at)}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}
