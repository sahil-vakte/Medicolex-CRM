import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, StatusBadge, Badge, Flash } from '@/components/ui';
import { addDays, fmtDate, todayLocal } from '@/lib/util';

export default async function Doctors({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const today = todayLocal();
  const rows = all<{ id: number; name: string; email: string; status: string; gmc_number: string; indemnity_expiry: string | null; specs: string; venues: string; open_cases: number; done: number }>(`
    SELECT u.id, u.name, u.email, u.status, d.gmc_number, d.indemnity_expiry,
      (SELECT GROUP_CONCAT(s.name, ', ') FROM doctor_specialties ds JOIN specialties s ON s.id = ds.specialty_id WHERE ds.doctor_id = u.id) AS specs,
      (SELECT GROUP_CONCAT(v.name, ', ') FROM doctor_venues dv JOIN venues v ON v.id = dv.venue_id WHERE dv.doctor_id = u.id) AS venues,
      (SELECT COUNT(*) FROM cases c WHERE c.doctor_id = u.id AND c.status NOT IN ('invoiced','post_report','closed','cancelled')) AS open_cases,
      (SELECT COUNT(*) FROM cases c WHERE c.doctor_id = u.id AND c.released_at IS NOT NULL) AS done
    FROM users u LEFT JOIN doctors d ON d.user_id = u.id WHERE u.role = 'doctor' ORDER BY u.name`);
  return (
    <>
      <PageHeader title="Doctors" subtitle="Independent experts. Doctors with expired documents cannot be allocated cases." actions={<Link className="btn-primary" href="/admin/doctors/new">Invite doctor</Link>} />
      <Flash sp={sp} />
      <div className="card overflow-x-auto"><table className="tbl">
        <thead><tr><th>Doctor</th><th>GMC</th><th>Specialties</th><th>Venues</th><th>Indemnity</th><th>Open</th><th>Released</th><th>Status</th></tr></thead>
        <tbody>{rows.map((d) => (
          <tr key={d.id}><td><Link className="link font-medium" href={`/admin/doctors/${d.id}`}>{d.name}</Link><div className="text-xs text-slate-500">{d.email}</div></td><td>{d.gmc_number}</td><td className="text-xs">{d.specs}</td><td className="text-xs">{d.venues}</td>
            <td>{!d.indemnity_expiry ? <Badge tone="red">Missing</Badge> : d.indemnity_expiry < today ? <Badge tone="red">Expired {fmtDate(d.indemnity_expiry)}</Badge> : d.indemnity_expiry <= addDays(today, 30) ? <Badge tone="amber">Expires {fmtDate(d.indemnity_expiry)}</Badge> : <span className="text-xs">{fmtDate(d.indemnity_expiry)}</span>}</td>
            <td>{d.open_cases}</td><td>{d.done}</td><td><StatusBadge status={d.status} /></td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
