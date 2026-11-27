import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import { all, get } from '@/lib/db';
import { requireSolicitor } from '@/lib/auth';
import { balance, type Invoice } from '@/lib/finance';
import { getSetting } from '@/lib/settings';
import { PageHeader, Card, KV, StatusBadge, Flash } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { fmtDate, fmtUtc, money } from '@/lib/util';
import { payInvoiceAction } from './actions';

export default async function SolicitorInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireSolicitor();
  const { id } = await params;
  const sp = await searchParams;
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ? AND firm_id = ?', [Number(id), u.firm_id]);
  if (!inv) notFound();
  const lines = all<{ description: string; amount_pence: number }>('SELECT * FROM invoice_lines WHERE invoice_id = ?', [inv.id]);
  const pays = all<{ amount_pence: number; method: string; paid_at: string }>('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id', [inv.id]);
  const credits = all<{ number: string; amount_pence: number; reason: string }>('SELECT * FROM credit_notes WHERE invoice_id = ?', [inv.id]);
  const bal = balance(inv);
  return (
    <>
      <PageHeader back={{ href: '/solicitor/invoices', label: 'Invoices' }} title={`Invoice ${inv.number}`} actions={<><StatusBadge status={inv.status} /><a className="btn" href={appPath(`/api/pdf/invoice/${inv.id}`)} target="_blank">Download PDF</a></>} />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card title="Details">
          <KV rows={[['Issued', fmtDate(inv.issue_date)], ['Terms', inv.terms === 'deferred' ? 'Deferred until settlement' : 'On delivery'], ['Due', inv.due_date ? fmtDate(inv.due_date) : 'When the claim settles'], ['Long-stop date', inv.long_stop_date ? fmtDate(inv.long_stop_date) : '—']]} />
          <table className="tbl mt-5"><thead><tr><th>Description</th><th className="text-right">Amount</th></tr></thead><tbody>
            {lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="text-right">{money(l.amount_pence)}</td></tr>)}
            <tr><td className="text-right">Subtotal</td><td className="text-right">{money(inv.subtotal_pence)}</td></tr>
            <tr><td className="text-right">VAT</td><td className="text-right">{money(inv.vat_pence)}</td></tr>
            <tr><td className="text-right font-semibold">Total</td><td className="text-right font-semibold">{money(inv.total_pence)}</td></tr>
            {credits.map((c) => <tr key={c.number}><td className="text-right">Credit note {c.number} ({c.reason})</td><td className="text-right">−{money(c.amount_pence)}</td></tr>)}
            {pays.map((p, i) => <tr key={i}><td className="text-right">Paid {fmtUtc(p.paid_at)} ({p.method === 'stripe' ? 'card' : 'bank transfer'})</td><td className="text-right">−{money(p.amount_pence)}</td></tr>)}
            <tr><td className="text-right font-semibold">Balance due</td><td className="text-right font-semibold">{money(bal)}</td></tr>
          </tbody></table>
        </Card>
        <div className="space-y-6">
          {bal > 0 && inv.status !== 'void' && (
            <Card title="Pay by card">
              <p className="mb-3 text-sm text-slate-600">Secure card payment through Stripe. Card details never touch Medicolex systems.</p>
              <form action={payInvoiceAction}><input type="hidden" name="invoice_id" value={inv.id} /><SubmitButton className="btn-primary w-full">Pay {money(bal)} now</SubmitButton></form>
            </Card>
          )}
          {bal > 0 && (
            <Card title="Pay by bank transfer">
              <KV rows={[['Account name', getSetting('bank_account_name')], ['Bank', getSetting('bank_name')], ['Sort code', getSetting('bank_sort_code')], ['Account number', getSetting('bank_account_number')], ['Reference', inv.number]]} />
              <p className="hint mt-3">Medicolex marks the invoice as paid when the transfer arrives.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
