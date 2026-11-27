import { appPath } from '@/lib/app-path';
import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { PageHeader, Card, Empty, StatusBadge, Stat } from '@/components/ui';
import { fmtDate, fmtUtc, money } from '@/lib/util';

export default async function Statements() {
  const u = await requireDoctor();
  const st = all<{ id: number; number: string; period_start: string; period_end: string; total_pence: number; status: string; paid_at: string | null }>('SELECT * FROM doctor_statements WHERE doctor_id = ? ORDER BY id DESC', [u.id]);
  const unbilled = all<{ description: string; amount_pence: number; created_at: string }>('SELECT * FROM doctor_fee_entries WHERE doctor_id = ? AND statement_id IS NULL ORDER BY id DESC', [u.id]);
  const paid = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM doctor_statements WHERE doctor_id = ? AND status = 'paid'`, [u.id])!.t;
  const due = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM doctor_statements WHERE doctor_id = ? AND status = 'issued'`, [u.id])!.t;
  return (
    <>
      <PageHeader title="Fee statements" subtitle="Self-billing statements issued by Medicolex for your completed work." />
      <div className="mb-6 grid grid-cols-3 gap-4">
        <Stat label="Not yet on a statement" value={money(unbilled.reduce((s, e) => s + e.amount_pence, 0))} />
        <Stat label="Issued, awaiting payment" value={money(due)} tone="amber" />
        <Stat label="Paid to date" value={money(paid)} tone="green" />
      </div>
      <Card title="Statements" pad={false}>
        {!st.length ? <div className="p-5"><Empty>No statements yet. Statements are issued monthly.</Empty></div> : (
          <table className="tbl"><thead><tr><th>Statement</th><th>Period</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>
            {st.map((s) => <tr key={s.id}><td><Link className="link" href={`/doctor/statements/${s.id}`}>{s.number}</Link></td><td>{fmtDate(s.period_start)} – {fmtDate(s.period_end)}</td><td>{money(s.total_pence)}</td><td><StatusBadge status={s.status} />{s.paid_at && <div className="text-xs text-slate-500">{fmtDate(s.paid_at)}</div>}</td><td><a className="btn btn-sm" href={appPath(`/api/pdf/statement/${s.id}`)} target="_blank">PDF</a></td></tr>)}
          </tbody></table>
        )}
      </Card>
      <Card title="Work not yet on a statement" className="mt-6" pad={false}>
        {!unbilled.length ? <div className="p-5"><Empty>Nothing pending.</Empty></div> : <table className="tbl"><thead><tr><th>Date</th><th>Item</th><th>Fee</th></tr></thead><tbody>{unbilled.map((e, i) => <tr key={i}><td>{fmtUtc(e.created_at)}</td><td>{e.description}</td><td>{money(e.amount_pence)}</td></tr>)}</tbody></table>}
      </Card>
    </>
  );
}
