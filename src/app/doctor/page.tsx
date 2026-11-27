import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { CASE_SELECT, type CaseFull } from '@/lib/cases';
import { PageHeader, Stat, Card, Empty, Badge, Flash } from '@/components/ui';
import CaseTable from '@/components/CaseTable';
import { fmtDate, fmtDateTime, money, nowLocal, todayLocal, addDays } from '@/lib/util';

export default async function DoctorHome({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireDoctor();
  const sp = await searchParams;
  const n = (sql: string, p: unknown[] = []) => get<{ n: number }>(sql, [u.id, ...p])!.n;
  const appts = all<{ case_id: number; start_at: string; venue_name: string; reference: string; first_name: string; last_name: string; specialty: string }>(`
    SELECT a.case_id, a.start_at, v.name AS venue_name, c.reference, cl.first_name, cl.last_name, s.name AS specialty FROM appointments a JOIN venues v ON v.id = a.venue_id JOIN cases c ON c.id = a.case_id
    JOIN claimants cl ON cl.id = c.claimant_id JOIN specialties s ON s.id = c.specialty_id WHERE a.doctor_id = ? AND a.status = 'booked' AND substr(a.start_at,1,10) >= ? ORDER BY a.start_at LIMIT 12`, [u.id, todayLocal()]);
  const action = all<CaseFull>(`${CASE_SELECT} WHERE c.doctor_id = ? AND (c.status IN ('attended','drafting','awaiting_signature') OR (c.status = 'booked' AND EXISTS (SELECT 1 FROM appointments a WHERE a.case_id = c.id AND a.status = 'booked' AND a.start_at < ?))
     OR EXISTS (SELECT 1 FROM reports r WHERE r.case_id = c.id AND r.status IN ('returned','awaiting_signature')) OR EXISTS (SELECT 1 FROM post_requests p WHERE p.case_id = c.id AND p.status = 'with_doctor')) ORDER BY c.target_release_by`, [u.id, nowLocal()]);
  const d = get<{ indemnity_expiry: string | null }>('SELECT indemnity_expiry FROM doctors WHERE user_id = ?', [u.id]);
  const owed = get<{ t: number }>(`SELECT COALESCE(SUM(amount_pence),0) t FROM doctor_fee_entries e LEFT JOIN doctor_statements s ON s.id = e.statement_id WHERE e.doctor_id = ? AND (s.id IS NULL OR s.status != 'paid')`, [u.id])!.t;
  return (
    <>
      <PageHeader title={`Welcome, ${u.name}`} subtitle="Your offers, appointments and reports." />
      <Flash sp={sp} />
      {d?.indemnity_expiry && d.indemnity_expiry <= addDays(todayLocal(), 30) && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your indemnity insurance {d.indemnity_expiry < todayLocal() ? 'expired' : 'expires'} on {fmtDate(d.indemnity_expiry)}. <Link href="/doctor/profile" className="link">Upload your renewal</Link> – you cannot be offered new cases with expired documents.</div>
      )}
      <div className="mb-6 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <Stat label="New offers" value={n(`SELECT COUNT(*) n FROM offers WHERE doctor_id = ? AND status = 'pending'`)} href="/doctor/offers" tone="amber" />
        <Stat label="Upcoming appointments" value={appts.length} />
        <Stat label="Reports needing action" value={action.length} tone={action.length ? 'red' : undefined} />
        <Stat label="Fees owed to you" value={money(owed)} href="/doctor/statements" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Upcoming appointments">
          {!appts.length ? <Empty>No appointments booked.</Empty> : (
            <ul className="divide-y divide-slate-100">{appts.map((a) => (
              <li key={a.case_id + a.start_at} className="flex items-center justify-between py-2 text-sm">
                <div><div className="font-medium">{fmtDateTime(a.start_at)} · {a.venue_name}</div><div className="text-slate-500">{a.first_name} {a.last_name} · {a.specialty}</div></div>
                <Link href={`/doctor/cases/${a.case_id}?tab=consultation`} className="btn btn-sm">Open</Link>
              </li>))}</ul>
          )}
        </Card>
        <Card title="Needs your action" pad={false}>
          {!action.length ? <div className="p-5"><Empty>Nothing waiting.</Empty></div> : (
            <ul className="divide-y divide-slate-100">{action.map((c) => {
              const rep = get<{ status: string }>(`SELECT status FROM reports WHERE case_id = ? AND status IN ('returned','awaiting_signature') LIMIT 1`, [c.id]);
              const req = get(`SELECT 1 FROM post_requests WHERE case_id = ? AND status = 'with_doctor'`, [c.id]);
              const label = req ? 'Answer solicitor request' : rep?.status === 'returned' ? 'Returned by QA' : rep?.status === 'awaiting_signature' || c.status === 'awaiting_signature' ? 'Sign report' : c.status === 'booked' ? 'Mark attendance' : c.status === 'attended' ? 'Generate draft' : 'Continue draft';
              return <li key={c.id} className="flex items-center justify-between px-5 py-2 text-sm"><div><div className="font-medium">{c.reference} · {c.first_name} {c.last_name}</div><div className="text-xs text-slate-500">Report by {fmtDate(c.target_release_by)}</div></div><Link href={`/doctor/cases/${c.id}?tab=${c.status === 'booked' ? 'consultation' : 'report'}`} className="btn btn-sm"><Badge tone="amber">{label}</Badge></Link></li>;
            })}</ul>
          )}
        </Card>
      </div>
    </>
  );
}
