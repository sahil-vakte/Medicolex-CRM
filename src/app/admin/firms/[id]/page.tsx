import { notFound } from 'next/navigation';
import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Card, Flash, Field, StatusBadge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import * as A from '@/lib/admin-actions';
import { fmtUtc, money } from '@/lib/util';

export default async function FirmDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const f = get<any>('SELECT * FROM firms WHERE id = ?', [Number(id)]);
  if (!f) notFound();
  const users = all<{ id: number; name: string; email: string; role: string; status: string; last_login_at: string | null }>('SELECT * FROM users WHERE firm_id = ? ORDER BY role, name', [f.id]);
  const prices = all<{ id: number; label: string; amount_pence: number; specialty: string; override: number | null }>(`SELECT p.id, p.label, p.amount_pence, s.name AS specialty, fp.amount_pence AS override FROM price_items p JOIN specialties s ON s.id = p.specialty_id LEFT JOIN firm_prices fp ON fp.price_item_id = p.id AND fp.firm_id = ? ORDER BY s.id, p.id`, [f.id]);
  const back = `/admin/firms/${f.id}`;
  return (
    <>
      <PageHeader back={{ href: '/admin/firms', label: 'Firms' }} title={f.name} subtitle={`SRA ${f.sra_number}`} actions={<><StatusBadge status={f.status} /><Link className="btn" href={`/admin/cases?firm=${f.id}`}>Cases</Link><Link className="btn" href={`/admin/invoices?firm=${f.id}`}>Invoices</Link></>} />
      <Flash sp={sp} />
      <div className="mb-6 flex flex-wrap gap-2">
        {f.status !== 'approved' && <form action={A.firmStatusAction}><input type="hidden" name="firm_id" value={f.id} /><input type="hidden" name="status" value="approved" /><SubmitButton>Approve firm</SubmitButton></form>}
        {f.status === 'approved' && <form action={A.firmStatusAction}><input type="hidden" name="firm_id" value={f.id} /><input type="hidden" name="status" value="suspended" /><SubmitButton className="btn-danger" confirm="Suspend this firm? It will not be able to send new instructions.">Suspend firm</SubmitButton></form>}
        {f.status === 'pending' && <p className="text-sm text-slate-600">Check the SRA number on the SRA register before approving.</p>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Firm details and terms">
          <form action={A.updateFirmAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="firm_id" value={f.id} />
            <Field label="Name" name="name" defaultValue={f.name} required /><Field label="SRA number" name="sra_number" defaultValue={f.sra_number} />
            <Field label="Address" name="address" defaultValue={f.address} /><Field label="Postcode" name="postcode" defaultValue={f.postcode} />
            <Field label="Phone" name="phone" defaultValue={f.phone} /><Field label="Billing contact" name="billing_name" defaultValue={f.billing_name} />
            <Field label="Billing email" name="billing_email" defaultValue={f.billing_email} />
            <label className="block"><span className="label">Payment terms</span><select name="payment_terms" defaultValue={f.payment_terms} className="input"><option value="on_delivery">On delivery</option><option value="deferred">Deferred until claim settles</option></select></label>
            <Field label="Payment days" name="payment_days" type="number" defaultValue={f.payment_days} />
            <Field label="Long-stop (months, deferred)" name="long_stop_months" type="number" defaultValue={f.long_stop_months} />
            <label className="block"><span className="label">Invoicing</span><select name="invoice_mode" defaultValue={f.invoice_mode} className="input"><option value="per_report">Per report (at release)</option><option value="monthly">Monthly</option></select></label>
            <div className="flex items-end"><SubmitButton>Save</SubmitButton></div>
          </form>
        </Card>
        <Card title="Firm-specific prices (leave blank to use the price list)">
          <form action={A.firmPricesAction} className="space-y-2">
            <input type="hidden" name="firm_id" value={f.id} />
            <table className="tbl"><thead><tr><th>Item</th><th>List price</th><th>Firm price (£)</th></tr></thead><tbody>
              {prices.map((p) => <tr key={p.id}><td className="text-xs">{p.specialty}: {p.label}</td><td className="text-xs">{money(p.amount_pence)}</td><td><input name={`p_${p.id}`} defaultValue={p.override != null ? (p.override / 100).toFixed(2) : ''} className="input py-1" /></td></tr>)}
            </tbody></table>
            <SubmitButton>Save prices</SubmitButton>
          </form>
        </Card>
      </div>
      <Card title="Users" className="mt-6">
        <table className="tbl mb-4"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
          {users.map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.email}</td><td>{x.role === 'firm_admin' ? 'Firm admin' : 'Fee-earner'}</td><td><StatusBadge status={x.status} /></td><td className="text-xs">{fmtUtc(x.last_login_at)}</td>
            <td className="text-right"><form action={A.userStatusAction}><input type="hidden" name="user_id" value={x.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="status" value={x.status === 'active' ? 'disabled' : 'active'} /><SubmitButton className="btn btn-sm">{x.status === 'active' ? 'Deactivate' : 'Activate'}</SubmitButton></form></td></tr>)}
        </tbody></table>
        <form action={A.inviteFirmUserAction} className="grid gap-3 sm:grid-cols-5 sm:items-end">
          <input type="hidden" name="firm_id" value={f.id} />
          <Field label="Name" name="name" required /><Field label="Email" name="email" type="email" required /><Field label="Mobile" name="phone" />
          <label className="block"><span className="label">Role</span><select name="role" className="input"><option value="fee_earner">Fee-earner</option><option value="firm_admin">Firm admin</option></select></label>
          <SubmitButton>Invite user</SubmitButton>
        </form>
      </Card>
    </>
  );
}
