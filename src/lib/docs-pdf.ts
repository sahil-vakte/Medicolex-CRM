import { all, get } from './db';
import { buildPdf, type Block } from './pdf';
import { getSetting } from './settings';
import { fmtDate, money } from './util';
import { balance, type Invoice } from './finance';

const legal = () => `${getSetting('company_name')} is a trading name of ${getSetting('legal_name')} (Company No. ${getSetting('company_number')}).`;

export async function invoicePdf(invId: number): Promise<Buffer> {
  const inv = get<Invoice & { firm_name: string; firm_address: string; postcode: string; billing_name: string }>(
    `SELECT i.*, f.name AS firm_name, f.address AS firm_address, f.postcode, f.billing_name FROM invoices i JOIN firms f ON f.id = i.firm_id WHERE i.id = ?`, [invId])!;
  const lines = all<{ description: string; amount_pence: number }>('SELECT * FROM invoice_lines WHERE invoice_id = ?', [invId]);
  const credits = all<{ number: string; amount_pence: number; reason: string }>('SELECT * FROM credit_notes WHERE invoice_id = ?', [invId]);
  const pays = all<{ amount_pence: number; method: string; paid_at: string; reference: string }>('SELECT * FROM payments WHERE invoice_id = ?', [invId]);
  const blocks: Block[] = [
    { type: 'kv', rows: [
      ['Invoice number', inv.number], ['Issue date', fmtDate(inv.issue_date)],
      ['Payment terms', inv.terms === 'deferred' ? `Deferred until the claim settles${inv.long_stop_date ? ' (long-stop ' + fmtDate(inv.long_stop_date) + ')' : ''}` : 'On delivery'],
      ['Due date', inv.due_date ? fmtDate(inv.due_date) : 'On settlement of the claim'],
      ['Bill to', `${inv.billing_name || ''}\n${inv.firm_name}\n${inv.firm_address || ''} ${inv.postcode || ''}`],
      ['From', `${getSetting('legal_name')}\n${getSetting('company_address')}\nVAT ${getSetting('vat_number')}`],
    ] },
    { type: 'table', head: ['Description', 'Amount'], widths: [0.8, 0.2], rows: lines.map((l) => [l.description, money(l.amount_pence)]) },
    { type: 'table', head: ['', ''], widths: [0.8, 0.2], rows: [
      ['Subtotal', money(inv.subtotal_pence)], [`VAT${getSetting('vat_enabled') === 'true' ? ' at ' + getSetting('vat_rate') + '%' : ''}`, money(inv.vat_pence)], ['Total', money(inv.total_pence)],
      ...credits.map((c) => [`Credit note ${c.number}: ${c.reason}`, '-' + money(c.amount_pence)]),
      ...pays.map((p) => [`Payment received ${fmtDate(p.paid_at)} (${p.method === 'stripe' ? 'card' : 'bank transfer'})`, '-' + money(p.amount_pence)]),
      ['Balance due', money(balance(inv))],
    ] },
    { type: 'heading', text: 'How to pay' },
    { type: 'para', text: `Pay by card using the Pay now button on the invoice in the Medicolex portal, or by bank transfer to:\n${getSetting('bank_account_name')}, ${getSetting('bank_name')}\nSort code ${getSetting('bank_sort_code')}   Account ${getSetting('bank_account_number')}\nReference: ${inv.number}` },
  ];
  return buildPdf({ title: `Invoice ${inv.number}`, subtitle: inv.firm_name, footerRef: inv.number, company: getSetting('company_name'), legalLine: legal() }, blocks);
}

export async function statementPdf(id: number): Promise<Buffer> {
  const s = get<{ number: string; doctor_id: number; period_start: string; period_end: string; total_pence: number; status: string; paid_at: string | null; name: string; bank_name: string; bank_sort_code: string; bank_account: string }>(
    `SELECT st.*, u.name, d.bank_name, d.bank_sort_code, d.bank_account FROM doctor_statements st JOIN users u ON u.id = st.doctor_id LEFT JOIN doctors d ON d.user_id = st.doctor_id WHERE st.id = ?`, [id])!;
  const entries = all<{ description: string; amount_pence: number; created_at: string }>('SELECT * FROM doctor_fee_entries WHERE statement_id = ? ORDER BY id', [id]);
  const blocks: Block[] = [
    { type: 'para', text: 'Self-billing invoice. This document is issued by Medicolex on behalf of the expert under a self-billing agreement.', muted: true },
    { type: 'kv', rows: [['Statement', s.number], ['Expert', s.name], ['Period', `${fmtDate(s.period_start)} to ${fmtDate(s.period_end)}`], ['Payment to', `${s.bank_name || ''} ${s.bank_sort_code || ''} ${s.bank_account ? '****' + s.bank_account.slice(-4) : ''}`], ['Status', s.status === 'paid' ? `Paid ${fmtDate(s.paid_at)}` : 'Issued – awaiting payment']] },
    { type: 'table', head: ['Date', 'Item', 'Amount'], widths: [0.18, 0.62, 0.2], rows: entries.map((e) => [fmtDate(e.created_at), e.description, money(e.amount_pence)]) },
    { type: 'table', head: ['', ''], widths: [0.8, 0.2], rows: [['Total', money(s.total_pence)]] },
  ];
  return buildPdf({ title: `Fee statement ${s.number}`, subtitle: s.name, footerRef: s.number, company: getSetting('company_name'), legalLine: legal() }, blocks);
}
