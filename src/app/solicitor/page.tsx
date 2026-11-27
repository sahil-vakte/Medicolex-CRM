import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireSolicitor } from '@/lib/auth';
import { CASE_SELECT, caseScope, type CaseFull } from '@/lib/cases';
import { PageHeader, Stat, Card, Flash } from '@/components/ui';
import CaseTable from '@/components/CaseTable';
import { money } from '@/lib/util';

export default async function SolicitorHome({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireSolicitor();
  const sp = await searchParams;
  const s = caseScope(u);
  const n = (where: string) => get<{ n: number }>(`SELECT COUNT(*) n FROM cases c WHERE ${s.where} AND ${where}`, s.params)!.n;
  const open = all<CaseFull>(`${CASE_SELECT} WHERE ${s.where} AND c.status NOT IN ('closed','cancelled') ORDER BY c.updated_at DESC LIMIT 15`, s.params);
  const owed = get<{ t: number; n: number }>(`SELECT COALESCE(SUM(total_pence - credited_pence - paid_pence),0) t, COUNT(*) n FROM invoices WHERE firm_id = ? AND status IN ('issued','part_paid')`, [u.firm_id])!;
  const overdue = get<{ n: number }>(`SELECT COUNT(*) n FROM invoices WHERE firm_id = ? AND status IN ('issued','part_paid') AND due_date IS NOT NULL AND due_date < date('now')`, [u.firm_id])!.n;
  return (
    <>
      <PageHeader title={`Welcome, ${u.name.split(' ')[0]}`} subtitle="Your instructions and what happens next." actions={<Link href="/solicitor/cases/new" className="btn-primary">New instruction</Link>} />
      <Flash sp={sp} />
      <div className="mb-6 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-5">
        <Stat label="Open cases" value={n(`c.status NOT IN ('closed','cancelled','invoiced')`)} href="/solicitor/cases" />
        <Stat label="Awaiting client booking" value={n(`c.status IN ('awaiting_booking','dna')`)} href="/solicitor/cases?status=awaiting_booking" tone="amber" />
        <Stat label="Reports released" value={n(`c.status IN ('invoiced','post_report','closed')`)} href="/solicitor/cases?status=released" tone="green" />
        <Stat label="Outstanding invoices" value={money(owed.t)} sub={`${owed.n} invoice(s)`} href="/solicitor/invoices" />
        <Stat label="Overdue invoices" value={overdue} tone={overdue ? 'red' : undefined} href="/solicitor/invoices?filter=overdue" />
      </div>
      <Card title="Open cases and next steps" pad={false}><CaseTable rows={open} hrefBase="/solicitor/cases" view="solicitor" /></Card>
    </>
  );
}
