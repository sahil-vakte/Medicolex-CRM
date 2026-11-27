import { all } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { CASE_SELECT, type CaseFull } from '@/lib/cases';
import { PageHeader, Card, Empty, Flash, KV, Badge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { fmtDate, fmtUtc } from '@/lib/util';
import { respondOfferAction } from '@/lib/doctor-actions';

export default async function Offers({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireDoctor();
  const sp = await searchParams;
  const offers = all<CaseFull & { offer_id: number; expires_at: string; sent_at: string }>(`${CASE_SELECT.replace('SELECT c.*,', 'SELECT c.*, o.id AS offer_id, o.expires_at, o.sent_at,')} JOIN offers o ON o.case_id = c.id WHERE o.doctor_id = ? AND o.status = 'pending' ORDER BY o.sent_at`, [u.id]);
  return (
    <>
      <PageHeader title="Case offers" subtitle="Accept or decline each offer. Offers expire if not answered in time." />
      <Flash sp={sp} />
      {!offers.length && <Empty>No offers waiting.</Empty>}
      <div className="space-y-6">
        {offers.map((c) => (
          <Card key={c.offer_id} title={<span>{c.reference} · {c.specialty_name} {c.turnaround === 'urgent' && <Badge tone="red">Urgent</Badge>}</span>} actions={<span className="text-xs text-slate-500">Expires {fmtUtc(c.expires_at)}</span>}>
            <KV rows={[['Claimant', `${c.first_name} ${c.last_name}`], ['Date of birth', fmtDate(c.dob)], ['Instructing firm', c.firm_name], ['Defendant / claim type', c.claim_type], ['Incident', `${fmtDate(c.incident_date)} · ${c.incident_type}`], ['Injured side', c.injured_side], ['Report type', c.report_type_name], ['Target report date', fmtDate(c.target_release_by)]]} />
            <p className="mt-3 text-sm"><span className="font-medium">Injury: </span>{c.injury_description}</p>
            <div className="mt-5 grid gap-6 lg:grid-cols-2">
              <form action={respondOfferAction} className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50/40 p-4">
                <input type="hidden" name="offer_id" value={c.offer_id} /><input type="hidden" name="decision" value="accept" />
                <h3 className="text-sm">Conflict-of-interest declaration</h3>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="no_treating" className="mt-1" /> I have never treated this claimant.</label>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="no_link_parties" className="mt-1" /> I have no link to the claimant, the instructing firm or any other party.</label>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="no_other" className="mt-1" /> I know of no other reason I cannot act independently under CPR Part 35.</label>
                <textarea name="conflict_notes" className="input" rows={2} placeholder="Notes (optional)" />
                <SubmitButton>Accept case</SubmitButton>
              </form>
              <form action={respondOfferAction} className="space-y-2 rounded-md border border-slate-200 p-4">
                <input type="hidden" name="offer_id" value={c.offer_id} /><input type="hidden" name="decision" value="decline" />
                <h3 className="text-sm">Decline</h3>
                <select name="reason" className="input" required defaultValue=""><option value="" disabled>Choose a reason…</option><option>Conflict of interest</option><option>No capacity within the turnaround</option><option>Outside my area of expertise</option><option>Other</option></select>
                <SubmitButton className="btn">Decline offer</SubmitButton>
              </form>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
