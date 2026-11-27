import { all } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { CASE_SELECT, STATUS_LABELS, type CaseFull } from '@/lib/cases';
import { PageHeader, Flash } from '@/components/ui';
import CaseTable from '@/components/CaseTable';

export default async function DoctorCases({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireDoctor();
  const sp = await searchParams;
  const where = ['c.doctor_id = ?']; const p: unknown[] = [u.id];
  if (sp.status) { where.push('c.status = ?'); p.push(sp.status); }
  if (sp.q) { where.push(`(c.reference LIKE ? OR cl.first_name || ' ' || cl.last_name LIKE ?)`); p.push(`%${sp.q}%`, `%${sp.q}%`); }
  const rows = all<CaseFull>(`${CASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.id DESC`, p);
  return (
    <>
      <PageHeader title="My cases" />
      <Flash sp={sp} />
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Search reference or claimant" className="input max-w-xs" />
        <select name="status" defaultValue={sp.status || ''} className="input max-w-xs"><option value="">All statuses</option>{Object.entries(STATUS_LABELS).filter(([k]) => !['awaiting_allocation', 'offered'].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn">Filter</button>
      </form>
      <CaseTable rows={rows} hrefBase="/doctor/cases" view="doctor" />
    </>
  );
}
