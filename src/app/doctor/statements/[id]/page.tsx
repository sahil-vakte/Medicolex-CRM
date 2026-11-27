import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import { all, get } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { PageHeader, Card, StatusBadge } from '@/components/ui';
import { fmtDate, fmtUtc, money } from '@/lib/util';

export default async function Statement({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireDoctor();
  const { id } = await params;
  const s = get<{ id: number; number: string; period_start: string; period_end: string; total_pence: number; status: string; paid_at: string | null; payment_reference: string | null }>('SELECT * FROM doctor_statements WHERE id = ? AND doctor_id = ?', [Number(id), u.id]);
  if (!s) notFound();
  const e = all<{ description: string; amount_pence: number; created_at: string }>('SELECT * FROM doctor_fee_entries WHERE statement_id = ? ORDER BY id', [s.id]);
  return (
    <>
      <PageHeader back={{ href: '/doctor/statements', label: 'Statements' }} title={`Statement ${s.number}`} subtitle={`${fmtDate(s.period_start)} – ${fmtDate(s.period_end)}`} actions={<><StatusBadge status={s.status} /><a className="btn" href={appPath(`/api/pdf/statement/${s.id}`)} target="_blank">Download PDF</a></>} />
      <Card pad={false}><table className="tbl"><thead><tr><th>Date</th><th>Item</th><th className="text-right">Fee</th></tr></thead><tbody>
        {e.map((x, i) => <tr key={i}><td>{fmtUtc(x.created_at)}</td><td>{x.description}</td><td className="text-right">{money(x.amount_pence)}</td></tr>)}
        <tr><td colSpan={2} className="text-right font-semibold">Total</td><td className="text-right font-semibold">{money(s.total_pence)}</td></tr>
      </tbody></table></Card>
      {s.paid_at && <p className="mt-3 text-sm text-slate-600">Paid on {fmtDate(s.paid_at)}{s.payment_reference ? ` (ref ${s.payment_reference})` : ''}.</p>}
    </>
  );
}
