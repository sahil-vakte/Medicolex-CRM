import Link from 'next/link';
import { STATUS_LABELS, SOLICITOR_STATUS, turnaroundRisk, type CaseFull } from '@/lib/cases';
import { fmtDate } from '@/lib/util';
import { StatusBadge, Badge, Empty } from './ui';

export default function CaseTable({ rows, hrefBase, view }: { rows: CaseFull[]; hrefBase: string; view: 'admin' | 'solicitor' | 'doctor' }) {
  if (!rows.length) return <Empty>No cases match.</Empty>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr>
          <th>Reference</th><th>Claimant</th><th>Specialty</th>
          {view !== 'solicitor' && <th>Firm</th>}{view !== 'doctor' && <th>Expert</th>}
          <th>Status</th><th>Target</th><th>Received</th>
        </tr></thead>
        <tbody>
          {rows.map((c) => {
            const risk = turnaroundRisk(c);
            const pre = ['awaiting_allocation', 'offered', 'awaiting_booking', 'dna'].includes(c.status);
            return (
              <tr key={c.id}>
                <td><Link className="link font-medium" href={`${hrefBase}/${c.id}`}>{c.reference}</Link>{c.turnaround === 'urgent' && <div><Badge tone="red">Urgent</Badge></div>}</td>
                <td>{c.first_name} {c.last_name}{view === 'solicitor' && c.solicitor_ref && <div className="text-xs text-slate-500">{c.solicitor_ref}</div>}</td>
                <td>{c.specialty_name}</td>
                {view !== 'solicitor' && <td className="text-xs">{c.firm_name}</td>}
                {view !== 'doctor' && <td className="text-xs">{c.doctor_name || '—'}</td>}
                <td><StatusBadge status={c.status} label={view === 'solicitor' ? SOLICITOR_STATUS[c.status] : STATUS_LABELS[c.status]} /></td>
                <td className="text-xs">
                  {['invoiced', 'post_report', 'closed', 'cancelled'].includes(c.status) ? '—' : <>
                    <div>{pre ? 'Appointment by' : 'Report by'} {fmtDate(pre ? c.target_appointment_by : c.target_release_by)}</div>
                    {risk !== 'ok' && <Badge tone={risk === 'breached' ? 'red' : 'amber'}>{risk === 'breached' ? 'Breached' : 'At risk'}</Badge>}
                  </>}
                </td>
                <td className="text-xs text-slate-500">{fmtDate(c.submitted_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
