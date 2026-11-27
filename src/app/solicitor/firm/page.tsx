import { redirect } from 'next/navigation';
import { all, get } from '@/lib/db';
import { requireSolicitor } from '@/lib/auth';
import { PageHeader, Card, KV, Flash, Field, StatusBadge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { fmtUtc } from '@/lib/util';
import { inviteFeeEarnerAction, setUserStatusAction, updateBillingAction } from './actions';

export default async function FirmPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireSolicitor();
  if (u.role !== 'firm_admin') redirect('/solicitor');
  const sp = await searchParams;
  const f = get<any>('SELECT * FROM firms WHERE id = ?', [u.firm_id])!;
  const users = all<{ id: number; name: string; email: string; role: string; status: string; last_login_at: string | null }>(`SELECT * FROM users WHERE firm_id = ? ORDER BY role, name`, [u.firm_id]);
  return (
    <>
      <PageHeader title="Firm and users" subtitle={f.name} />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Firm profile">
          <KV rows={[['Firm', f.name], ['SRA number', f.sra_number], ['Address', `${f.address || ''} ${f.postcode || ''}`], ['Payment terms', f.payment_terms === 'deferred' ? `Deferred to settlement (${f.payment_days} days after)` : `On delivery, ${f.payment_days} days`], ['Invoicing', f.invoice_mode === 'monthly' ? 'Monthly' : 'Per report']]} />
          <p className="hint mt-3">To change your firm name, SRA number, terms or price list, message Medicolex.</p>
          <form action={updateBillingAction} className="mt-5 grid gap-3 sm:grid-cols-2">
            <Field label="Billing contact" name="billing_name" defaultValue={f.billing_name} required />
            <Field label="Billing email" name="billing_email" type="email" defaultValue={f.billing_email} required />
            <Field label="Phone" name="phone" defaultValue={f.phone} />
            <div className="flex items-end"><SubmitButton>Save billing details</SubmitButton></div>
          </form>
        </Card>
        <Card title="Invite a fee-earner">
          <form action={inviteFeeEarnerAction} className="space-y-3">
            <Field label="Name" name="name" required />
            <Field label="Email" name="email" type="email" required />
            <Field label="Mobile" name="phone" />
            <label className="block"><span className="label">Role</span><select name="role" className="input"><option value="fee_earner">Fee-earner</option><option value="firm_admin">Firm admin</option></select></label>
            <SubmitButton>Send invitation</SubmitButton>
          </form>
        </Card>
      </div>
      <Card title="Users" className="mt-6" pad={false}>
        <table className="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
          {users.map((x) => (
            <tr key={x.id}><td>{x.name}</td><td>{x.email}</td><td>{x.role === 'firm_admin' ? 'Firm admin' : 'Fee-earner'}</td><td><StatusBadge status={x.status} /></td><td className="text-xs">{fmtUtc(x.last_login_at)}</td>
              <td className="text-right">{x.id !== u.id && (
                <form action={setUserStatusAction}><input type="hidden" name="user_id" value={x.id} /><input type="hidden" name="status" value={x.status === 'active' ? 'disabled' : 'active'} />
                  <SubmitButton className="btn btn-sm" confirm={x.status === 'active' ? 'Deactivate this user? They will no longer be able to sign in.' : undefined}>{x.status === 'active' ? 'Deactivate' : 'Reactivate'}</SubmitButton></form>)}</td></tr>
          ))}
        </tbody></table>
      </Card>
    </>
  );
}
