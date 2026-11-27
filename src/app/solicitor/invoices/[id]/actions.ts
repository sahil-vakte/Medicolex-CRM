'use server';
import { redirect } from 'next/navigation';
import { requireSolicitor } from '@/lib/auth';
import { get, run } from '@/lib/db';
import { balance, type Invoice } from '@/lib/finance';
import { createCheckout, stripeEnabled } from '@/lib/stripe';
import { int } from '@/lib/util';

export async function payInvoiceAction(fd: FormData) {
  const u = await requireSolicitor();
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ? AND firm_id = ?', [int(fd, 'invoice_id'), u.firm_id]);
  if (!inv) redirect('/solicitor/invoices');
  if (!stripeEnabled()) redirect(`/pay/${inv.id}`);
  let url = '';
  try {
    const s = await createCheckout({ invoiceId: inv.id, number: inv.number, amountPence: balance(inv), email: u.email });
    run('UPDATE invoices SET stripe_session_id = ? WHERE id = ?', [s.id, inv.id]);
    url = s.url;
  } catch (e: any) {
    redirect(`/solicitor/invoices/${inv.id}?err=` + encodeURIComponent('Card payment is unavailable: ' + e.message));
  }
  redirect(url);
}
