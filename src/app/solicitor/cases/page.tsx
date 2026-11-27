import Link from 'next/link';
import { all } from '@/lib/db';
import { requireSolicitor } from '@/lib/auth';
import { CASE_SELECT, caseScope, SOLICITOR_STATUS, type CaseFull } from '@/lib/cases';
import { PageHeader, Flash } from '@/components/ui';
import CaseTable from '@/components/CaseTable';

const GROUPS: Record<string, string[]> = {
  received: ['awaiting_allocation', 'offered'], awaiting_booking: ['awaiting_booking', 'dna'], booked: ['booked'],
  preparing: ['attended', 'drafting', 'in_qa', 'awaiting_signature', 'signed'], released: ['invoiced', 'post_report', 'closed'], on_hold: ['on_hold'], cancelled: ['cancelled'],
};

export default async function SolicitorCases({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireSolicitor();
  const sp = await searchParams;
  const s = caseScope(u);
  const where = [s.where]; const params: unknown[] = [...s.params];
  if (sp.status && GROUPS[sp.status]) { where.push(`c.status IN (${GROUPS[sp.status].map(() => '?').join(',')})`); params.push(...GROUPS[sp.status]); }
  if (sp.q) { where.push(`(c.reference LIKE ? OR cl.first_name || ' ' || cl.last_name LIKE ? OR c.solicitor_ref LIKE ?)`); params.push(`%${sp.q}%`, `%${sp.q}%`, `%${sp.q}%`); }
  if (sp.mine === '1') { where.push('c.fee_earner_id = ?'); params.push(u.id); }
  const rows = all<CaseFull>(`${CASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.id DESC`, params);
  return (
    <>
      <PageHeader title="Cases" actions={<Link href="/solicitor/cases/new" className="btn-primary">New instruction</Link>} />
      <Flash sp={sp} />
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Search reference, claimant or your ref" className="input max-w-xs" />
        <select name="status" defaultValue={sp.status || ''} className="input max-w-xs">
          <option value="">All statuses</option>
          {Object.keys(GROUPS).map((g) => <option key={g} value={g}>{SOLICITOR_STATUS[GROUPS[g][0]] || g}</option>)}
        </select>
        {u.role === 'firm_admin' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="mine" value="1" defaultChecked={sp.mine === '1'} /> Only my cases</label>}
        <button className="btn">Filter</button>
      </form>
      <CaseTable rows={rows} hrefBase="/solicitor/cases" view="solicitor" />
    </>
  );
}
