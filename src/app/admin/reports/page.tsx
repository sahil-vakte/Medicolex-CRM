import { appPath } from '@/lib/app-path';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { STATUS_LABELS } from '@/lib/cases';
import { PageHeader, Card, Stat } from '@/components/ui';
import { addDays, daysBetween, money, todayLocal } from '@/lib/util';

function Bars({ rows, fmt = (n: number) => String(n) }: { rows: { label: string; value: number; sub?: string }[]; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-slate-400">No data.</p>;
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(120px,38%)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-slate-600" title={r.label}>{r.label}</span>
          <div className="h-3 rounded bg-slate-100"><div className="h-3 rounded bg-brand-500" style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <span className="w-24 text-right font-medium">{fmt(r.value)}{r.sub && <span className="block text-xs font-normal text-slate-400">{r.sub}</span>}</span>
        </div>
      ))}
    </div>
  );
}

export default async function Dashboards({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const today = todayLocal();
  const from = sp.from || addDays(today, -365), to = sp.to || today;
  const specFilter = sp.specialty ? 'AND c.specialty_id = ' + Number(sp.specialty) : '';
  const range = `date(c.submitted_at) BETWEEN '${from}' AND '${to}' ${specFilter}`;
  const specs = all<{ id: number; name: string }>('SELECT id, name FROM specialties');
  const byStatus = all<{ status: string; n: number }>(`SELECT c.status, COUNT(*) n FROM cases c WHERE ${range} GROUP BY c.status`);
  const byFirm = all<{ label: string; value: number }>(`SELECT f.name label, COUNT(*) value FROM cases c JOIN firms f ON f.id = c.firm_id WHERE ${range} GROUP BY f.id ORDER BY value DESC`);
  const byDoctor = all<{ label: string; value: number }>(`SELECT u.name label, COUNT(*) value FROM cases c JOIN users u ON u.id = c.doctor_id WHERE ${range} GROUP BY u.id ORDER BY value DESC`);
  const bySpec = all<{ label: string; value: number }>(`SELECT s.name label, COUNT(*) value FROM cases c JOIN specialties s ON s.id = c.specialty_id WHERE ${range} GROUP BY s.id`);
  const byVenue = all<{ label: string; value: number }>(`SELECT v.name label, COUNT(DISTINCT a.case_id) value FROM appointments a JOIN venues v ON v.id = a.venue_id JOIN cases c ON c.id = a.case_id WHERE ${range} AND a.status IN ('booked','attended') GROUP BY v.id`);
  // Turnaround
  const done = all<{ turnaround: string; submitted_at: string; attended_at: string | null; released_at: string | null; target_appointment_by: string; target_release_by: string }>(`SELECT c.* FROM cases c WHERE ${range} AND c.released_at IS NOT NULL`);
  const ta = (t: string) => {
    const list = done.filter((c) => c.turnaround === t);
    const avg = (f: (c: typeof list[0]) => number) => list.length ? Math.round(list.reduce((s, c) => s + f(c), 0) / list.length) : 0;
    return {
      n: list.length,
      toAppt: avg((c) => (c.attended_at ? daysBetween(c.submitted_at, c.attended_at) : 0)),
      toRelease: avg((c) => (c.attended_at && c.released_at ? daysBetween(c.attended_at, c.released_at) : 0)),
      total: avg((c) => daysBetween(c.submitted_at, c.released_at!)),
      onTime: list.length ? Math.round((list.filter((c) => c.released_at!.slice(0, 10) <= c.target_release_by).length / list.length) * 100) : 0,
    };
  };
  const std = ta('standard'), urg = ta('urgent');
  // Utilisation (last 90 days and next 42)
  const util = all<{ name: string; published: number; booked: number; attended: number; dna: number }>(`
    SELECT u.name, COUNT(s.id) published, SUM(s.status = 'booked') booked,
      (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = u.id AND a.status = 'attended' AND a.start_at >= ?) attended,
      (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = u.id AND a.status = 'dna' AND a.start_at >= ?) dna
    FROM users u LEFT JOIN slots s ON s.doctor_id = u.id AND s.start_at BETWEEN ? AND ? WHERE u.role = 'doctor' GROUP BY u.id ORDER BY u.name`, [addDays(today, -90), addDays(today, -90), addDays(today, -90), addDays(today, 42) + 'T23:59']);
  // Finance
  const billed = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM invoices WHERE status != 'void' AND issue_date BETWEEN ? AND ?`, [from, to])!.t;
  const collected = get<{ t: number }>(`SELECT COALESCE(SUM(amount_pence),0) t FROM payments WHERE date(paid_at) BETWEEN ? AND ?`, [from, to])!.t;
  const open = all<{ due_date: string | null; bal: number; firm: string }>(`SELECT i.due_date, (i.total_pence - i.credited_pence - i.paid_pence) bal, f.name firm FROM invoices i JOIN firms f ON f.id = i.firm_id WHERE i.status IN ('issued','part_paid')`);
  const aged = { current: 0, d30: 0, d60: 0, d90: 0, d90p: 0, deferred: 0 };
  for (const o of open) {
    if (!o.due_date) { aged.deferred += o.bal; continue; }
    const od = daysBetween(o.due_date, today);
    if (od <= 0) aged.current += o.bal; else if (od <= 30) aged.d30 += o.bal; else if (od <= 60) aged.d60 += o.bal; else if (od <= 90) aged.d90 += o.bal; else aged.d90p += o.bal;
  }
  const debtByFirm = Object.entries(open.reduce((m, o) => ({ ...m, [o.firm]: (m[o.firm] || 0) + o.bal }), {} as Record<string, number>)).map(([label, value]) => ({ label, value }));
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - (5 - i)); return d.toISOString().slice(0, 7); });
  const monthly = months.map((m) => ({ m, billed: get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM invoices WHERE status != 'void' AND substr(issue_date,1,7) = ?`, [m])!.t, collected: get<{ t: number }>(`SELECT COALESCE(SUM(amount_pence),0) t FROM payments WHERE substr(paid_at,1,7) = ?`, [m])!.t }));
  const feesOwed = get<{ t: number }>(`SELECT COALESCE(SUM(e.amount_pence),0) t FROM doctor_fee_entries e LEFT JOIN doctor_statements s ON s.id = e.statement_id WHERE s.id IS NULL OR s.status = 'issued'`)!.t;
  const feesPaid = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM doctor_statements WHERE status = 'paid'`)!.t;
  const maxM = Math.max(1, ...monthly.flatMap((m) => [m.billed, m.collected]));
  return (
    <>
      <PageHeader title="Dashboards and exports" subtitle="Operational and financial reporting. Filter by specialty and the date the instruction was received."
        actions={<><a className="btn" href={appPath("/api/export/cases")}>Cases CSV</a><a className="btn" href={appPath("/api/export/invoices")}>Invoices CSV</a><a className="btn" href={appPath("/api/export/payments")}>Payments CSV</a><a className="btn" href={appPath("/api/export/doctor-fees")}>Doctor fees CSV</a></>} />
      <form className="mb-6 flex flex-wrap items-end gap-2">
        <label className="block"><span className="label">Specialty</span><select name="specialty" defaultValue={sp.specialty || ''} className="input"><option value="">All</option>{specs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="block"><span className="label">From</span><input type="date" name="from" defaultValue={from} className="input" /></label>
        <label className="block"><span className="label">To</span><input type="date" name="to" defaultValue={to} className="input" /></label>
        <button className="btn">Apply</button>
      </form>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-6">
        <Stat label="Billed" value={money(billed)} /><Stat label="Collected" value={money(collected)} tone="green" />
        <Stat label="Owed (all open)" value={money(open.reduce((s, o) => s + o.bal, 0))} /><Stat label="Deferred to settlement" value={money(aged.deferred)} />
        <Stat label="Doctor fees owed" value={money(feesOwed)} tone="amber" /><Stat label="Doctor fees paid" value={money(feesPaid)} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Cases by status"><Bars rows={byStatus.sort((a, b) => Object.keys(STATUS_LABELS).indexOf(a.status) - Object.keys(STATUS_LABELS).indexOf(b.status)).map((s) => ({ label: STATUS_LABELS[s.status] || s.status, value: s.n }))} /></Card>
        <Card title="Turnaround against targets (released reports)">
          <table className="tbl"><thead><tr><th></th><th>Standard</th><th>Urgent</th></tr></thead><tbody>
            <tr><td>Reports released</td><td>{std.n}</td><td>{urg.n}</td></tr>
            <tr><td>Avg days instruction → examination</td><td>{std.toAppt}</td><td>{urg.toAppt}</td></tr>
            <tr><td>Avg days examination → release</td><td>{std.toRelease}</td><td>{urg.toRelease}</td></tr>
            <tr><td>Avg days end to end</td><td>{std.total}</td><td>{urg.total}</td></tr>
            <tr><td className="font-medium">Released by target date</td><td className="font-medium">{std.onTime}%</td><td className="font-medium">{urg.onTime}%</td></tr>
          </tbody></table>
        </Card>
        <Card title="Cases by specialty"><Bars rows={bySpec} /></Card>
        <Card title="Cases by firm"><Bars rows={byFirm} /></Card>
        <Card title="Cases by doctor"><Bars rows={byDoctor} /></Card>
        <Card title="Cases by venue"><Bars rows={byVenue} /></Card>
        <Card title="Doctor utilisation (slots from 90 days ago to 6 weeks ahead)" className="lg:col-span-2">
          <table className="tbl"><thead><tr><th>Doctor</th><th>Slots published</th><th>Booked</th><th>Utilisation</th><th>Attended (90 days)</th><th>DNA (90 days)</th></tr></thead><tbody>
            {util.map((u) => <tr key={u.name}><td>{u.name}</td><td>{u.published}</td><td>{u.booked || 0}</td><td>{u.published ? Math.round(((u.booked || 0) / u.published) * 100) : 0}%</td><td>{u.attended}</td><td>{u.dna}</td></tr>)}
          </tbody></table>
        </Card>
        <Card title="Billed and collected – last 6 months">
          <div className="flex h-48 items-end gap-3">
            {monthly.map((m) => (
              <div key={m.m} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-40 w-full items-end justify-center gap-1">
                  <div className="w-1/3 rounded-t bg-brand-500" style={{ height: `${(m.billed / maxM) * 100}%` }} title={`Billed ${money(m.billed)}`} />
                  <div className="w-1/3 rounded-t bg-emerald-500" style={{ height: `${(m.collected / maxM) * 100}%` }} title={`Collected ${money(m.collected)}`} />
                </div>
                <div className="text-xs text-slate-500">{m.m}</div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-4 text-xs"><span><span className="mr-1 inline-block h-2 w-2 bg-brand-500" />Billed</span><span><span className="mr-1 inline-block h-2 w-2 bg-emerald-500" />Collected</span></div>
        </Card>
        <Card title="Aged debt">
          <Bars fmt={money} rows={[{ label: 'Not yet due', value: aged.current }, { label: '1–30 days overdue', value: aged.d30 }, { label: '31–60 days overdue', value: aged.d60 }, { label: '61–90 days overdue', value: aged.d90 }, { label: '90+ days overdue', value: aged.d90p }, { label: 'Deferred (awaiting settlement)', value: aged.deferred }]} />
          <h3 className="mb-2 mt-5 text-sm">Owed by firm</h3>
          <Bars fmt={money} rows={debtByFirm} />
        </Card>
      </div>
    </>
  );
}
