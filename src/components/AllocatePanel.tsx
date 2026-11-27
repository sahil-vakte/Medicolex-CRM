import { all } from '@/lib/db';
import { fmtDate, fmtDateTime, nowLocal, todayLocal } from '@/lib/util';
import { Badge, Card, Empty } from './ui';
import SubmitButton from './SubmitButton';

export default function AllocatePanel({ caseId, specialtyId, action, back, compact }: { caseId: number; specialtyId: number; action: (fd: FormData) => Promise<void>; back: string; compact?: boolean }) {
  const today = todayLocal();
  const docs = all<{ id: number; name: string; indemnity_expiry: string | null; open_cases: number; next_slot: string | null; next_venue: string | null; expired_docs: number; venues: string }>(`
    SELECT u.id, u.name, d.indemnity_expiry,
      (SELECT COUNT(*) FROM cases c WHERE c.doctor_id = u.id AND c.status NOT IN ('invoiced','post_report','closed','cancelled')) AS open_cases,
      (SELECT MIN(s.start_at) FROM slots s WHERE s.doctor_id = u.id AND s.status = 'open' AND s.start_at > ?) AS next_slot,
      (SELECT v.name FROM slots s JOIN venues v ON v.id = s.venue_id WHERE s.doctor_id = u.id AND s.status = 'open' AND s.start_at > ? ORDER BY s.start_at LIMIT 1) AS next_venue,
      (SELECT COUNT(*) FROM doctor_documents dd WHERE dd.doctor_id = u.id AND dd.expiry_date IS NOT NULL AND dd.expiry_date < ? AND dd.doc_type != 'indemnity') AS expired_docs,
      (SELECT GROUP_CONCAT(v.name, ', ') FROM doctor_venues dv JOIN venues v ON v.id = dv.venue_id WHERE dv.doctor_id = u.id) AS venues
    FROM users u JOIN doctors d ON d.user_id = u.id JOIN doctor_specialties ds ON ds.doctor_id = u.id
    WHERE u.role = 'doctor' AND u.status = 'active' AND ds.specialty_id = ? ORDER BY next_slot IS NULL, next_slot`, [nowLocal(), nowLocal(), today, specialtyId]);
  const body = !docs.length ? <Empty>No active doctors are set up for this specialty.</Empty> : (
    <form action={action}>
      <input type="hidden" name="case_id" value={caseId} /><input type="hidden" name="back" value={back} />
      <table className="tbl"><thead><tr><th></th><th>Doctor</th><th>Next free slot</th><th>Open cases</th><th>Venues</th><th>Documents</th></tr></thead><tbody>
        {docs.map((d) => {
          const blocked = !d.indemnity_expiry || d.indemnity_expiry < today || d.expired_docs > 0;
          return (
            <tr key={d.id} className={blocked ? 'opacity-50' : ''}>
              <td><input type="radio" name="doctor_id" value={d.id} disabled={blocked} required /></td>
              <td className="font-medium">{d.name}</td>
              <td className="text-xs">{d.next_slot ? `${fmtDateTime(d.next_slot)} · ${d.next_venue}` : 'No availability published'}</td>
              <td>{d.open_cases}</td>
              <td className="text-xs">{d.venues}</td>
              <td>{blocked ? <Badge tone="red">Expired – cannot allocate</Badge> : <Badge tone="green">Indemnity to {fmtDate(d.indemnity_expiry)}</Badge>}</td>
            </tr>
          );
        })}
      </tbody></table>
      <div className="mt-3"><SubmitButton>Offer case to selected doctor</SubmitButton></div>
    </form>
  );
  return compact ? body : <Card title="Allocate to a doctor">{body}</Card>;
}
