import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { balance, type Invoice } from '@/lib/finance';
import { PageHeader, Card, KV, StatusBadge, Flash, Field, Badge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import * as A from '@/lib/admin-actions';
import { fmtDate, fmtUtc, money } from '@/lib/util';

export default async function AdminInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const inv = get<Invoice & { firm: string }>('SELECT i.*, f.name AS firm FROM invoices i JOIN firms f ON f.id = i.firm_id WHERE i.id = ?', [Number(id)]);
  if (!inv) notFound();
  const lines = all<{ description: string; amount_pence: number; case_id: number | null }>('SELECT * FROM invoice_lines WHERE invoice_id = ?', [inv.id]);
  const pays = all<{ amount_pence: number; method: string; reference: string; paid_at: string; who: string | null }>('SELECT p.*, u.name AS who FROM payments p LEFT JOIN users u ON u.id = p.recorded_by WHERE invoice_id = ? ORDER BY p.id', [inv.id]);
  const credits = all<{ number: string; amount_pence: number; reason: string; created_at: string }>('SELECT * FROM credit_notes WHERE invoice_id = ?', [inv.id]);
  const chasers = all<{ subject: string; created_at: string; to_address: string | null; channel: string }>(`SELECT * FROM notifications WHERE template = 'invoice_chaser' AND link LIKE ? AND channel = 'email' ORDER BY id DESC`, [`%/invoices/${inv.id}`]);
  const bal = balance(inv);
  return (
    <>
      <PageHeader back={{ href: '/admin/invoices', label: 'Invoices' }} title={`Invoice ${inv.number}`} subtitle={<Link className="link" href={`/admin/firms/${inv.firm_id}`}>{inv.firm}</Link>} actions={<><StatusBadge status={inv.status} /><a className="btn" href={appPath(`/api/pdf/invoice/${inv.id}`)} target="_blank">PDF</a></>} />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card title="Invoice">
            <KV rows={[['Issued', fmtDate(inv.issue_date)], ['Terms', inv.terms === 'deferred' ? 'Deferred until settlement' : 'On delivery'], ['Due', inv.due_date ? fmtDate(inv.due_date) : 'On settlement'], ['Long-stop', inv.long_stop_date ? fmtDate(inv.long_stop_date) : '—'], ['Settled', inv.settled_at ? fmtDate(inv.settled_at) : '—'], ['Chasers', inv.chasers_paused ? 'Paused' : `Active${inv.chaser_stages ? ' (sent: ' + inv.chaser_stages + ')' : ''}`]]} />
            <table className="tbl mt-4"><tbody>
              {lines.map((l, i) => <tr key={i}><td>{l.case_id ? <Link className="link" href={`/admin/cases/${l.case_id}?tab=finance`}>{l.description}</Link> : l.description}</td><td className="text-right">{money(l.amount_pence)}</td></tr>)}
              <tr><td className="text-right">Subtotal</td><td className="text-right">{money(inv.subtotal_pence)}</td></tr>
              <tr><td className="text-right">VAT</td><td className="text-right">{money(inv.vat_pence)}</td></tr>
              <tr><td className="text-right font-semibold">Total</td><td className="text-right font-semibold">{money(inv.total_pence)}</td></tr>
              <tr><td className="text-right">Credited</td><td className="text-right">−{money(inv.credited_pence)}</td></tr>
              <tr><td className="text-right">Paid</td><td className="text-right">−{money(inv.paid_pence)}</td></tr>
              <tr><td className="text-right font-semibold">Balance</td><td className="text-right font-semibold">{money(bal)}</td></tr>
            </tbody></table>
          </Card>
          <Card title="Payments and credit notes">
            {!pays.length && !credits.length ? <p className="text-sm text-slate-500">None yet.</p> : <ul className="space-y-1 text-sm">
              {pays.map((p, i) => <li key={i}>{fmtUtc(p.paid_at)} · {money(p.amount_pence)} · {p.method === 'stripe' ? 'Card (Stripe)' : 'Bank transfer'} · ref {p.reference} {p.who ? `· recorded by ${p.who}` : ''}</li>)}
              {credits.map((c) => <li key={c.number}><Badge tone="amber">Credit {c.number}</Badge> {money(c.amount_pence)} · {c.reason} · {fmtUtc(c.created_at)}</li>)}
            </ul>}
          </Card>
          <Card title="Chasers sent">{!chasers.length ? <p className="text-sm text-slate-500">None.</p> : <ul className="space-y-1 text-sm">{chasers.map((c, i) => <li key={i}>{fmtUtc(c.created_at)} · {c.subject} → {c.to_address}</li>)}</ul>}</Card>
        </div>
        <div className="space-y-6">
          {bal > 0 && inv.status !== 'void' && (
            <Card title="Record a bank transfer">
              <form action={A.recordBankPaymentAction} className="space-y-3"><input type="hidden" name="invoice_id" value={inv.id} />
                <Field label="Amount received (£)" name="amount" defaultValue={(bal / 100).toFixed(2)} required /><Field label="Bank reference" name="reference" required />
                <SubmitButton>Record payment</SubmitButton></form>
            </Card>
          )}
          {inv.status !== 'void' && (
            <Card title="Credit note">
              <form action={A.creditNoteAction} className="space-y-3"><input type="hidden" name="invoice_id" value={inv.id} />
                <Field label="Amount (£)" name="amount" required /><Field label="Reason" name="reason" required /><SubmitButton className="btn">Issue credit note</SubmitButton></form>
            </Card>
          )}
          <Card title="Controls">
            <div className="space-y-3">
              <form action={A.invoiceFlagsAction}><input type="hidden" name="invoice_id" value={inv.id} /><input type="hidden" name="op" value="pause" /><SubmitButton className="btn w-full">{inv.chasers_paused ? 'Resume chasers' : 'Pause chasers'}</SubmitButton></form>
              <form action={A.invoiceFlagsAction} className="flex items-end gap-2"><input type="hidden" name="invoice_id" value={inv.id} /><input type="hidden" name="op" value="due" /><Field label="Change due date" name="due_date" type="date" defaultValue={inv.due_date} /><SubmitButton className="btn">Save</SubmitButton></form>
              {inv.paid_pence === 0 && inv.status !== 'void' && <form action={A.invoiceFlagsAction}><input type="hidden" name="invoice_id" value={inv.id} /><input type="hidden" name="op" value="void" /><SubmitButton className="btn-danger w-full" confirm="Void this invoice? Its charges can then be invoiced again.">Void invoice</SubmitButton></form>}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
