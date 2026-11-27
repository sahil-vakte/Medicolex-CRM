import { notFound } from 'next/navigation';
import AuthFrame from '../../login/AuthFrame';
import { requireSolicitor } from '@/lib/auth';
import { get } from '@/lib/db';
import { balance, type Invoice } from '@/lib/finance';
import { money } from '@/lib/util';
import SubmitButton from '@/components/SubmitButton';
import { testPayAction } from './actions';

/** Built-in test checkout used when STRIPE_SECRET_KEY is not set. No real money moves. */
export default async function TestCheckout({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireSolicitor();
  const { id } = await params;
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ? AND firm_id = ?', [Number(id), u.firm_id]);
  if (!inv) notFound();
  return (
    <AuthFrame title={`Pay ${money(balance(inv))}`} subtitle={`Invoice ${inv.number}`}>
      <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Test checkout: Stripe is not configured, so no real payment is taken. Add STRIPE_SECRET_KEY to use live Stripe Checkout.</div>
      <form action={testPayAction} className="space-y-3">
        <input type="hidden" name="invoice_id" value={inv.id} />
        <label className="block"><span className="label">Card number</span><input className="input" defaultValue="4242 4242 4242 4242" readOnly /></label>
        <div className="grid grid-cols-2 gap-3"><label className="block"><span className="label">Expiry</span><input className="input" defaultValue="12 / 30" readOnly /></label><label className="block"><span className="label">CVC</span><input className="input" defaultValue="123" readOnly /></label></div>
        <SubmitButton className="btn-primary w-full">Pay {money(balance(inv))}</SubmitButton>
        <a href={`/solicitor/invoices/${inv.id}`} className="block text-center text-sm">Cancel</a>
      </form>
    </AuthFrame>
  );
}
