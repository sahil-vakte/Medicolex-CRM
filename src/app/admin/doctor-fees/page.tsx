import { appPath } from '@/lib/app-path';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Card, Flash, StatusBadge, Stat, Empty, Field } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { generateStatementsAction, statementPaidAction } from '@/lib/admin-actions';
import { addDays, fmtDate, fmtUtc, money, todayLocal } from '@/lib/util';

export default async function DoctorFees({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const unbilled = all<{ doctor: string; description: string; amount_pence: number; created_at: string }>('SELECT e.*, u.name AS doctor FROM doctor_fee_entries e JOIN users u ON u.id = e.doctor_id WHERE e.statement_id IS NULL ORDER BY e.id DESC');
  const st = all<{ id: number; number: string; doctor: string; period_start: string; period_end: string; total_pence: number; status: string; paid_at: string | null; payment_reference: string | null }>('SELECT s.*, u.name AS doctor FROM doctor_statements s JOIN users u ON u.id = s.doctor_id ORDER BY s.id DESC');
  const owed = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM doctor_statements WHERE status = 'issued'`)!.t;
  const paid = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM doctor_statements WHERE status = 'paid'`)!.t;
  return (
    <>
      <PageHeader title="Doctor fees" subtitle="Fees are recorded per released report and chargeable extra. Statements are issued as self-billing invoices." actions={<a className="btn" href={appPath("/api/export/doctor-fees")}>Export CSV</a>} />
      <Flash sp={sp} />
      <div className="mb-6 grid grid-cols-3 gap-4">
        <Stat label="Not yet on a statement" value={money(unbilled.reduce((s, e) => s + e.amount_pence, 0))} />
        <Stat label="Statements awaiting payment" value={money(owed)} tone="amber" />
        <Stat label="Paid to doctors" value={money(paid)} tone="green" />
      </div>
      <Card title="Issue statements" className="mb-6">
        <form action={generateStatementsAction} className="flex flex-wrap items-end gap-3">
          <Field label="Period start" name="period_start" type="date" defaultValue={addDays(todayLocal(), -30)} /><Field label="Period end (fees up to)" name="period_end" type="date" defaultValue={todayLocal()} />
          <SubmitButton>Generate statements</SubmitButton>
        </form>
        <p className="hint mt-2">Statements are also generated automatically on the 1st of each month by the scheduled jobs.</p>
      </Card>
      <Card title="Statements" pad={false} className="mb-6">
        {!st.length ? <div className="p-5"><Empty>None.</Empty></div> : <table className="tbl"><thead><tr><th>Statement</th><th>Doctor</th><th>Period</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>
          {st.map((s) => <tr key={s.id}><td>{s.number}</td><td>{s.doctor}</td><td>{fmtDate(s.period_start)} – {fmtDate(s.period_end)}</td><td>{money(s.total_pence)}</td><td><StatusBadge status={s.status} />{s.paid_at && <div className="text-xs">{fmtDate(s.paid_at)} {s.payment_reference}</div>}</td>
            <td className="whitespace-nowrap text-right"><a className="btn btn-sm mr-1" href={appPath(`/api/pdf/statement/${s.id}`)} target="_blank">PDF</a>{s.status === 'issued' && <form action={statementPaidAction} className="inline-flex gap-1"><input type="hidden" name="statement_id" value={s.id} /><input name="reference" placeholder="Payment ref" className="input w-28 py-1 text-xs" required /><SubmitButton className="btn btn-sm">Mark paid</SubmitButton></form>}</td></tr>)}
        </tbody></table>}
      </Card>
      <Card title="Fees not yet on a statement" pad={false}>
        {!unbilled.length ? <div className="p-5"><Empty>None.</Empty></div> : <table className="tbl"><thead><tr><th>Date</th><th>Doctor</th><th>Item</th><th>Fee</th></tr></thead><tbody>{unbilled.map((e, i) => <tr key={i}><td className="text-xs">{fmtUtc(e.created_at)}</td><td>{e.doctor}</td><td>{e.description}</td><td>{money(e.amount_pence)}</td></tr>)}</tbody></table>}
      </Card>
    </>
  );
}
