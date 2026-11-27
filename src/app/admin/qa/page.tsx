import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { REPORT_KIND_LABEL, REPORT_STATUS_LABEL } from '@/lib/reports';
import { PageHeader, Card, Empty, StatusBadge } from '@/components/ui';
import { fmtDate } from '@/lib/util';

export default async function QaQueue() {
  await requireStaff();
  const rows = all<{ id: number; case_id: number; kind: string; status: string; current_version: number; reference: string; first_name: string; last_name: string; doctor: string; specialty: string; target_release_by: string }>(`
    SELECT r.*, c.reference, cl.first_name, cl.last_name, u.name AS doctor, s.name AS specialty, c.target_release_by FROM reports r JOIN cases c ON c.id = r.case_id JOIN claimants cl ON cl.id = c.claimant_id
    LEFT JOIN users u ON u.id = c.doctor_id JOIN specialties s ON s.id = c.specialty_id WHERE r.status IN ('in_qa','signed','awaiting_signature','returned') ORDER BY r.status = 'in_qa' DESC, r.status = 'signed' DESC, c.target_release_by`);
  const group = (st: string) => rows.filter((r) => r.status === st);
  const table = (list: typeof rows) => !list.length ? <div className="p-5"><Empty>None.</Empty></div> : (
    <table className="tbl"><thead><tr><th>Case</th><th>Report</th><th>Expert</th><th>Specialty</th><th>Report due</th><th>Status</th></tr></thead><tbody>
      {list.map((r) => <tr key={r.id}><td><Link className="link" href={`/admin/cases/${r.case_id}?tab=report&r=${r.id}`}>{r.reference}</Link><div className="text-xs">{r.first_name} {r.last_name}</div></td><td>{REPORT_KIND_LABEL[r.kind]} v{r.current_version}</td><td>{r.doctor}</td><td>{r.specialty}</td><td>{fmtDate(r.target_release_by)}</td><td><StatusBadge status={r.status} label={REPORT_STATUS_LABEL[r.status]} /></td></tr>)}
    </tbody></table>
  );
  return (
    <>
      <PageHeader title="QA and release" subtitle="Doctor drafts → Medicolex QA → doctor e-signature → Medicolex release." />
      <div className="space-y-6">
        <Card title="Waiting for QA review" pad={false}>{table(group('in_qa'))}</Card>
        <Card title="Signed – ready to release" pad={false}>{table(group('signed'))}</Card>
        <Card title="Waiting for the expert (signature or QA returns)" pad={false}>{table([...group('awaiting_signature'), ...group('returned')])}</Card>
      </div>
    </>
  );
}
