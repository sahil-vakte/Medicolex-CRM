import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { CASE_SELECT, turnaroundRisk, type CaseFull } from '@/lib/cases';
import { PageHeader, Stat, Card, Empty, Flash, Badge } from '@/components/ui';
import CaseTable from '@/components/CaseTable';
import { fmtDateTime, fmtUtc, money, todayLocal, addDays } from '@/lib/util';
import { getSetting } from '@/lib/settings';

export default async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const n = (sql: string, p: unknown[] = []) => get<{ n: number }>(sql, p)!.n;
  const today = todayLocal();
  const live = all<CaseFull>(`${CASE_SELECT} WHERE c.status NOT IN ('invoiced','post_report','closed','cancelled','on_hold')`);
  const risky = live.filter((c) => turnaroundRisk(c) !== 'ok');
  const monthStart = today.slice(0, 7) + '-01';
  const billed = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence),0) t FROM invoices WHERE status != 'void' AND issue_date >= ?`, [monthStart])!.t;
  const collected = get<{ t: number }>(`SELECT COALESCE(SUM(amount_pence),0) t FROM payments WHERE date(paid_at) >= ?`, [monthStart])!.t;
  const owed = get<{ t: number }>(`SELECT COALESCE(SUM(total_pence - credited_pence - paid_pence),0) t FROM invoices WHERE status IN ('issued','part_paid')`)!.t;
  const overdue = get<{ t: number; n: number }>(`SELECT COALESCE(SUM(total_pence - credited_pence - paid_pence),0) t, COUNT(*) n FROM invoices WHERE status IN ('issued','part_paid') AND due_date IS NOT NULL AND due_date < ?`, [today])!;
  const appts = all<{ case_id: number; start_at: string; venue: string; doctor: string; reference: string }>(`SELECT a.case_id, a.start_at, v.name venue, u.name doctor, c.reference FROM appointments a JOIN venues v ON v.id = a.venue_id JOIN users u ON u.id = a.doctor_id JOIN cases c ON c.id = a.case_id WHERE a.status = 'booked' AND substr(a.start_at,1,10) BETWEEN ? AND ? ORDER BY a.start_at`, [today, addDays(today, 1)]);
  const activity = all<{ case_id: number; message: string; created_at: string; reference: string }>(`SELECT e.case_id, e.message, e.created_at, c.reference FROM case_events e JOIN cases c ON c.id = e.case_id ORDER BY e.id DESC LIMIT 12`);
  const lastJobs = getSetting('last_jobs_run');
  return (
    <>
      <PageHeader title="Operations dashboard" subtitle="Your cases, team and finances at a glance." actions={<Link className="btn-primary" href="/admin/cases/new">New case</Link>} />
      <Flash sp={sp} />
      {!lastJobs && <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Automatic reminders are not enabled. <Link className="link" href="/admin/settings?tab=jobs">Review scheduled tasks</Link> in Settings.</div>}
      <h2 className="section-label">Case priorities <span className="text-xs font-medium text-slate-500">· What needs your attention</span></h2>
      <div className="mb-7 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-3">
        <Stat label="Awaiting allocation" value={n(`SELECT COUNT(*) n FROM cases WHERE status = 'awaiting_allocation'`)} href="/admin/allocation" tone="amber" />
        <Stat label="Offers pending" value={n(`SELECT COUNT(*) n FROM offers WHERE status = 'pending'`)} href="/admin/cases?status=offered" />
        <Stat label="Awaiting booking" value={n(`SELECT COUNT(*) n FROM cases WHERE status IN ('awaiting_booking','dna')`)} href="/admin/cases?status=awaiting_booking" />
        <Stat label="QA / release" value={n(`SELECT COUNT(*) n FROM reports WHERE status IN ('in_qa','signed')`)} href="/admin/qa" tone="amber" />
        <Stat label="Turnaround at risk" value={risky.length} href="/admin/cases?risk=1" tone={risky.length ? 'red' : undefined} />
        <Stat label="Post-report requests" value={n(`SELECT COUNT(*) n FROM post_requests WHERE status = 'submitted'`)} href="/admin/requests" />
      </div>
      <h2 className="section-label">Business overview <span className="text-xs font-medium text-slate-500">· Finance & people</span></h2>
      <div className="mb-7 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-3">
        <Stat label="Billed this month" value={money(billed)} href="/admin/invoices" />
        <Stat label="Collected this month" value={money(collected)} tone="green" />
        <Stat label="Owed to Medicolex" value={money(owed)} href="/admin/invoices?status=open" />
        <Stat label="Overdue" value={money(overdue.t)} sub={`${overdue.n} invoice(s)`} href="/admin/invoices?status=overdue" tone={overdue.n ? 'red' : undefined} />
        <Stat label="Firms awaiting approval" value={n(`SELECT COUNT(*) n FROM firms WHERE status = 'pending'`)} href="/admin/firms" />
        <Stat label="Doctor documents expiring" value={n(`SELECT COUNT(*) n FROM doctors WHERE indemnity_expiry <= ?`, [addDays(today, 30)])} href="/admin/doctors" />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card title="Appointments today and tomorrow">
          {!appts.length ? <Empty>No appointments scheduled for today or tomorrow.</Empty> : <ul className="divide-y divide-slate-100 text-sm">{appts.map((a) => <li key={a.case_id + a.start_at} className="flex justify-between py-2"><span>{fmtDateTime(a.start_at)} · {a.venue} · {a.doctor}</span><Link className="link" href={`/admin/cases/${a.case_id}`}>{a.reference}</Link></li>)}</ul>}
        </Card>
        <Card title="Recent activity">
          <ul className="divide-y divide-slate-100 text-sm">{activity.map((a, i) => <li key={i} className="py-2"><Link className="link" href={`/admin/cases/${a.case_id}`}>{a.reference}</Link> {a.message}<div className="text-xs text-slate-400">{fmtUtc(a.created_at)}</div></li>)}</ul>
        </Card>
      </div>
      <Card title={<span>Turnaround at risk or breached <Badge tone="red">{risky.length}</Badge></span>} pad={false}><CaseTable rows={risky} hrefBase="/admin/cases" view="admin" /></Card>
    </>
  );
}
