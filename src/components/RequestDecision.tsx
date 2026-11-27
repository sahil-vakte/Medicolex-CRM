import * as A from '@/lib/admin-actions';
import SubmitButton from './SubmitButton';

export default function RequestDecision({ id, type, back }: { id: number; type: string; back: string }) {
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <form action={A.requestDecisionAction} className="space-y-2 rounded-md bg-emerald-50/60 p-3">
        <input type="hidden" name="request_id" value={id} /><input type="hidden" name="decision" value="pass" /><input type="hidden" name="back" value={back} />
        {type !== 'amendment' && <label className="block"><span className="label">Fee (£) – leave blank for the price list</span><input name="fee" className="input" /></label>}
        <input name="note" className="input" placeholder="Note to solicitor (optional)" />
        <SubmitButton className="btn-primary btn-sm">Approve and pass to expert</SubmitButton>
      </form>
      <form action={A.requestDecisionAction} className="space-y-2 rounded-md bg-slate-50 p-3">
        <input type="hidden" name="request_id" value={id} /><input type="hidden" name="decision" value="reject" /><input type="hidden" name="back" value={back} />
        <input name="note" className="input" placeholder="Reason (sent to solicitor)" required />
        <SubmitButton className="btn btn-sm">Decline request</SubmitButton>
      </form>
    </div>
  );
}
