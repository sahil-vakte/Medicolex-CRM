import { appPath } from '@/lib/app-path';
import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { CASE_SELECT, STATUS_LABELS, turnaroundRisk, type CaseFull } from '@/lib/cases';
import { PageHeader, Flash, Pager } from '@/components/ui';
import CaseTable from '@/components/CaseTable';

export default async function AdminCases({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const where: string[] = ['1=1']; const p: unknown[] = [];
  if (sp.status === 'awaiting_booking') where.push(`c.status IN ('awaiting_booking','dna')`);
  else if (sp.status) { where.push('c.status = ?'); p.push(sp.status); }
  for (const [k, col] of [['specialty', 'c.specialty_id'], ['firm', 'c.firm_id'], ['doctor', 'c.doctor_id']] as const) if (sp[k]) { where.push(`${col} = ?`); p.push(Number(sp[k])); }
  if (sp.venue) { where.push(`EXISTS (SELECT 1 FROM appointments a WHERE a.case_id = c.id AND a.venue_id = ? AND a.status IN ('booked','attended'))`); p.push(Number(sp.venue)); }
  if (sp.turnaround) { where.push('c.turnaround = ?'); p.push(sp.turnaround); }
  if (sp.q) { where.push(`(c.reference LIKE ? OR cl.first_name || ' ' || cl.last_name LIKE ? OR c.solicitor_ref LIKE ?)`); p.push(`%${sp.q}%`, `%${sp.q}%`, `%${sp.q}%`); }
  let rows = all<CaseFull>(`${CASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.id DESC`, p);
  if (sp.risk) rows = rows.filter((c) => turnaroundRisk(c) !== 'ok');
  const page = Math.max(1, Number(sp.page) || 1), per = 25, pages = Math.ceil(rows.length / per);
  const opt = (sql: string) => all<{ id: number; name: string }>(sql);
  const qs = new URLSearchParams(Object.entries(sp).filter(([k]) => k !== 'page' && k !== 'ok' && k !== 'err')).toString();
  return (
    <>
      <PageHeader title="Cases" subtitle={`${rows.length} case(s)`} actions={<><a className="btn" href={appPath("/api/export/cases")}>Export CSV</a><Link className="btn-primary" href="/admin/cases/new">New case</Link></>} />
      <Flash sp={sp} />
      <form className="mb-4 grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <input name="q" defaultValue={sp.q} placeholder="Search" className="input lg:col-span-2" />
        <select name="status" defaultValue={sp.status || ''} className="input"><option value="">All statuses</option>{Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select name="specialty" defaultValue={sp.specialty || ''} className="input"><option value="">All specialties</option>{opt('SELECT id, name FROM specialties').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <select name="firm" defaultValue={sp.firm || ''} className="input"><option value="">All firms</option>{opt('SELECT id, name FROM firms ORDER BY name').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <select name="doctor" defaultValue={sp.doctor || ''} className="input"><option value="">All doctors</option>{opt(`SELECT id, name FROM users WHERE role = 'doctor' ORDER BY name`).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <select name="venue" defaultValue={sp.venue || ''} className="input"><option value="">All venues</option>{opt('SELECT id, name FROM venues').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <div className="flex gap-2"><label className="flex items-center gap-1 text-xs"><input type="checkbox" name="risk" value="1" defaultChecked={!!sp.risk} /> At risk</label><button className="btn">Filter</button></div>
      </form>
      <CaseTable rows={rows.slice((page - 1) * per, page * per)} hrefBase="/admin/cases" view="admin" />
      <Pager page={page} pages={pages} base={`/admin/cases?${qs}`} />
    </>
  );
}
