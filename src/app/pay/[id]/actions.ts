'use server';
import { redirect } from 'next/navigation';
import { requireSolicitor } from '@/lib/auth';
import { get } from '@/lib/db';
import { balance, recordPayment, type Invoice } from '@/lib/finance';
import { int, randomToken } from '@/lib/util';

export async function testPayAction(fd: FormData) {
  const u = await requireSolicitor();
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ? AND firm_id = ?', [int(fd, 'invoice_id'), u.firm_id]);
  if (!inv) redirect('/solicitor/invoices');
  const bal = balance(inv);
  if (bal > 0) await recordPayment(inv.id, bal, 'stripe', 'cs_test_' + randomToken(8), u.id, u.email);
  redirect(`/solicitor/invoices/${inv.id}?ok=` + encodeURIComponent('Thank you. Payment received.'));
}
