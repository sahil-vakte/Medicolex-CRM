import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { CASE_SELECT, type CaseFull } from '@/lib/cases';
import { PageHeader, Card, Empty, Flash, Badge } from '@/components/ui';
import AllocatePanel from '@/components/AllocatePanel';
import { allocateAction } from '@/lib/admin-actions';
import { fmtDate } from '@/lib/util';

export default async function Allocation({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const where = [`c.status = 'awaiting_allocation'`]; const p: unknown[] = [];
  if (sp.specialty) { where.push('c.specialty_id = ?'); p.push(Number(sp.specialty)); }
  if (sp.turnaround) { where.push('c.turnaround = ?'); p.push(sp.turnaround); }
  const rows = all<CaseFull>(`${CASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.turnaround = 'urgent' DESC, c.submitted_at`, p);
  const specs = all<{ id: number; name: string }>('SELECT id, name FROM specialties WHERE active = 1');
  return (
    <>
      <PageHeader title="Allocation queue" subtitle="Manual allocation. Only doctors set up for the case's specialty, with valid documents, can be offered a case." />
      <Flash sp={sp} />
      <form className="mb-4 flex gap-2">
        <select name="specialty" defaultValue={sp.specialty || ''} className="input max-w-xs"><option value="">All specialties</option>{specs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select name="turnaround" defaultValue={sp.turnaround || ''} className="input max-w-xs"><option value="">All turnarounds</option><option value="urgent">Urgent</option><option value="standard">Standard</option></select>
        <button className="btn">Filter</button>
      </form>
      {!rows.length && <Empty>Nothing waiting for allocation.</Empty>}
      <div className="space-y-6">
        {rows.map((c) => (
          <Card key={c.id} title={<span><Link className="link" href={`/admin/cases/${c.id}`}>{c.reference}</Link> · {c.specialty_name} {c.turnaround === 'urgent' && <Badge tone="red">Urgent</Badge>}</span>}
            actions={<span className="text-xs text-slate-500">Received {fmtDate(c.submitted_at)} · appointment target {fmtDate(c.target_appointment_by)}</span>}>
            <p className="mb-3 text-sm text-slate-600">{c.first_name} {c.last_name} · {c.firm_name} · {c.report_type_name} · {c.claimant_id && c.c_postcode} · {c.injury_description?.slice(0, 160)}</p>
            <AllocatePanel compact caseId={c.id} specialtyId={c.specialty_id} action={allocateAction} back="/admin/allocation" />
          </Card>
        ))}
      </div>
    </>
  );
}
