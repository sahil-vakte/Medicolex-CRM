import { all, get, insert, run, tx } from './db';
import { getNum, getSetting } from './settings';
import { addDays, addMonths, daysBetween, money, todayLocal } from './util';
import { notifyUser, notifyStaff } from './notify';
import { audit } from './audit';

export type Invoice = {
  id: number; number: string; firm_id: number; case_id: number | null; status: string; terms: string; issue_date: string; due_date: string | null;
  long_stop_date: string | null; settled_at: string | null; subtotal_pence: number; vat_pence: number; total_pence: number; credited_pence: number;
  paid_pence: number; chasers_paused: number; chaser_stages: string; stripe_session_id: string | null; created_at: string;
};

export function balance(inv: Invoice) { return inv.total_pence - inv.credited_pence - inv.paid_pence; }

export function addCharge(caseId: number, item: string, description: string, amount: number) {
  const c = get<{ firm_id: number }>('SELECT firm_id FROM cases WHERE id = ?', [caseId]);
  if (!c || amount <= 0) return;
  insert('INSERT INTO charges (case_id, firm_id, item, description, amount_pence) VALUES (?,?,?,?,?)', [caseId, c.firm_id, item, description, amount]);
}

function nextNumber(prefix: string, table: string): string {
  const year = todayLocal().slice(0, 4);
  const n = (get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE number LIKE ?`, [`${prefix}-${year}-%`])?.n || 0) + 1;
  return `${prefix}-${year}-${String(n).padStart(4, '0')}`;
}

function vatFor(subtotal: number) {
  return getSetting('vat_enabled') === 'true' ? Math.round(subtotal * getNum('vat_rate') / 100) : 0;
}

/** Create an invoice from a set of uninvoiced charges */
export function createInvoice(firmId: number, chargeIds: number[], caseId: number | null, issueDate = todayLocal()): number | null {
  if (!chargeIds.length) return null;
  const firm = get<{ payment_terms: string; payment_days: number; long_stop_months: number }>('SELECT * FROM firms WHERE id = ?', [firmId])!;
  const charges = all<{ id: number; case_id: number; description: string; amount_pence: number; reference: string }>(
    `SELECT ch.*, c.reference FROM charges ch JOIN cases c ON c.id = ch.case_id WHERE ch.id IN (${chargeIds.map(() => '?').join(',')}) AND ch.invoice_id IS NULL`, chargeIds);
  if (!charges.length) return null;
  const subtotal = charges.reduce((s, c) => s + c.amount_pence, 0);
  const vat = vatFor(subtotal);
  const deferred = firm.payment_terms === 'deferred';
  return tx(() => {
    const id = insert(`INSERT INTO invoices (number, firm_id, case_id, status, terms, issue_date, due_date, long_stop_date, subtotal_pence, vat_pence, total_pence)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [
      nextNumber(getSetting('invoice_prefix'), 'invoices'), firmId, caseId, 'issued', firm.payment_terms, issueDate,
      deferred ? null : addDays(issueDate, firm.payment_days), deferred ? addMonths(issueDate, firm.long_stop_months) : null, subtotal, vat, subtotal + vat,
    ]);
    for (const ch of charges) {
      insert('INSERT INTO invoice_lines (invoice_id, case_id, description, amount_pence) VALUES (?,?,?,?)', [id, ch.case_id, `${ch.reference}: ${ch.description}`, ch.amount_pence]);
      run('UPDATE charges SET invoice_id = ? WHERE id = ?', [id, ch.id]);
    }
    return id;
  });
}

/** Called at report release for per-report firms; returns invoice id if raised */
export async function invoiceCaseCharges(caseId: number): Promise<number | null> {
  const c = get<{ firm_id: number; invoice_mode: string }>('SELECT c.firm_id, f.invoice_mode FROM cases c JOIN firms f ON f.id = c.firm_id WHERE c.id = ?', [caseId]);
  if (!c || c.invoice_mode !== 'per_report') return null;
  const ids = all<{ id: number }>('SELECT id FROM charges WHERE case_id = ? AND invoice_id IS NULL', [caseId]).map((r) => r.id);
  const invId = createInvoice(c.firm_id, ids, caseId);
  if (invId) await announceInvoice(invId);
  return invId;
}

/** Monthly invoicing for firms on monthly mode */
export async function runMonthlyInvoicing(): Promise<number> {
  const firms = all<{ firm_id: number }>(`SELECT DISTINCT ch.firm_id FROM charges ch JOIN firms f ON f.id = ch.firm_id JOIN cases c ON c.id = ch.case_id
    WHERE ch.invoice_id IS NULL AND f.invoice_mode = 'monthly' AND c.status IN ('invoiced','post_report','closed','on_hold','cancelled','dna','awaiting_booking','booked')`);
  let n = 0;
  for (const f of firms) {
    const ids = all<{ id: number }>('SELECT id FROM charges WHERE firm_id = ? AND invoice_id IS NULL', [f.firm_id]).map((r) => r.id);
    const id = createInvoice(f.firm_id, ids, null);
    if (id) { n++; await announceInvoice(id); }
  }
  return n;
}

async function announceInvoice(invId: number) {
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ?', [invId])!;
  const admins = all<{ id: number }>(`SELECT id FROM users WHERE firm_id = ? AND role = 'firm_admin' AND status = 'active'`, [inv.firm_id]);
  const feeEarner = inv.case_id ? get<{ fee_earner_id: number }>('SELECT fee_earner_id FROM cases WHERE id = ?', [inv.case_id]) : undefined;
  const ids = new Set(admins.map((a) => a.id));
  if (feeEarner) ids.add(feeEarner.fee_earner_id);
  const terms = inv.terms === 'deferred' ? 'Payment is deferred until the claim settles.' : `Payment is due by ${inv.due_date}.`;
  for (const uid of ids) await notifyUser(uid, 'invoice_issued', `Invoice ${inv.number} issued`, `Invoice ${inv.number} for ${money(inv.total_pence)} has been issued. ${terms}`, { link: `/solicitor/invoices/${inv.id}`, caseId: inv.case_id });
}

export function refreshInvoiceStatus(invId: number) {
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ?', [invId]);
  if (!inv || inv.status === 'void') return;
  const bal = balance(inv);
  const status = bal <= 0 ? 'paid' : inv.paid_pence > 0 ? 'part_paid' : 'issued';
  run('UPDATE invoices SET status = ? WHERE id = ?', [status, invId]);
  if (status === 'paid') {
    // close cases whose invoices are all paid and that have no open post-report requests
    const caseIds = all<{ case_id: number }>('SELECT DISTINCT case_id FROM invoice_lines WHERE invoice_id = ? AND case_id IS NOT NULL', [invId]).map((r) => r.case_id);
    for (const cid of caseIds) {
      const unpaid = get(`SELECT 1 FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE il.case_id = ? AND i.status NOT IN ('paid','void')`, [cid]);
      const openReq = get(`SELECT 1 FROM post_requests WHERE case_id = ? AND status IN ('submitted','with_doctor','answered')`, [cid]);
      const c = get<{ status: string }>('SELECT status FROM cases WHERE id = ?', [cid]);
      if (!unpaid && !openReq && c?.status === 'invoiced') {
        run(`UPDATE cases SET status = 'closed', closed_at = ? WHERE id = ?`, [todayLocal(), cid]);
        insert('INSERT INTO case_events (case_id, type, message) VALUES (?,?,?)', [cid, 'closed', 'All invoices paid. Case closed.']);
      }
    }
  }
}

export async function recordPayment(invId: number, amount: number, method: 'stripe' | 'bank_transfer', reference: string, userId: number | null, actor: string) {
  insert('INSERT INTO payments (invoice_id, amount_pence, method, reference, recorded_by) VALUES (?,?,?,?,?)', [invId, amount, method, reference, userId]);
  run('UPDATE invoices SET paid_pence = paid_pence + ? WHERE id = ?', [amount, invId]);
  refreshInvoiceStatus(invId);
  audit({ userId, actor, action: 'payment.recorded', entity: 'invoice', entityId: invId, details: { amount, method, reference } });
  const inv = get<Invoice>('SELECT * FROM invoices WHERE id = ?', [invId])!;
  await notifyStaff('payment_received', `Payment received for ${inv.number}`, `${money(amount)} received by ${method === 'stripe' ? 'card (Stripe)' : 'bank transfer'}.`, { link: `/admin/invoices/${invId}`, emailOff: true });
}

export function issueCreditNote(invId: number, amount: number, reason: string, userId: number, actor: string) {
  insert('INSERT INTO credit_notes (number, invoice_id, amount_pence, reason, created_by) VALUES (?,?,?,?,?)', [nextNumber(getSetting('credit_prefix'), 'credit_notes'), invId, amount, reason, userId]);
  run('UPDATE invoices SET credited_pence = credited_pence + ? WHERE id = ?', [amount, invId]);
  refreshInvoiceStatus(invId);
  audit({ userId, actor, action: 'invoice.credit_note', entity: 'invoice', entityId: invId, details: { amount, reason } });
}

/** Deferred invoices fall due when the claim settles */
export async function markSettled(caseId: number, settledDate: string, userId: number, actor: string) {
  run('UPDATE cases SET settled_at = ? WHERE id = ?', [settledDate, caseId]);
  const invs = all<Invoice>(`SELECT DISTINCT i.* FROM invoices i JOIN invoice_lines il ON il.invoice_id = i.id WHERE il.case_id = ? AND i.terms = 'deferred' AND i.status NOT IN ('paid','void')`, [caseId]);
  for (const inv of invs) {
    const days = get<{ payment_days: number }>('SELECT payment_days FROM firms WHERE id = ?', [inv.firm_id])!.payment_days;
    run('UPDATE invoices SET settled_at = ?, due_date = ? WHERE id = ?', [settledDate, addDays(settledDate, days), inv.id]);
  }
  insert('INSERT INTO case_events (case_id, user_id, actor, type, message) VALUES (?,?,?,?,?)', [caseId, userId, actor, 'settled', `Claim marked as settled on ${settledDate}. Deferred invoices are now due.`]);
  audit({ userId, actor, action: 'case.settled', entity: 'case', entityId: caseId, details: { settledDate } });
  await notifyStaff('claim_settled', 'Claim settled – deferred invoice now due', 'A solicitor has marked a claim as settled.', { link: `/admin/cases/${caseId}` });
}

/** Automated chasers. Stages are days relative to the due date (negative = before). */
export async function runChasers(): Promise<number> {
  const today = todayLocal();
  const stages = getSetting('chaser_days').split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));
  // long-stop: deferred invoices with no settlement fall due on the long-stop date
  run(`UPDATE invoices SET due_date = long_stop_date WHERE terms = 'deferred' AND due_date IS NULL AND long_stop_date IS NOT NULL AND long_stop_date <= ?`, [today]);
  const invs = all<Invoice & { firm_name: string }>(`SELECT i.*, f.name AS firm_name FROM invoices i JOIN firms f ON f.id = i.firm_id
    WHERE i.status IN ('issued','part_paid') AND i.due_date IS NOT NULL AND i.chasers_paused = 0`);
  let sent = 0;
  for (const inv of invs) {
    const rel = daysBetween(inv.due_date!, today); // days past due
    const done = inv.chaser_stages ? inv.chaser_stages.split(',') : [];
    const due = stages.filter((s) => rel >= s && !done.includes(String(s)));
    if (!due.length) continue;
    const stage = Math.max(...due);
    const allDone = [...new Set([...done, ...due.map(String)])].join(',');
    run('UPDATE invoices SET chaser_stages = ? WHERE id = ?', [allDone, inv.id]);
    const msg = stage < 0 ? `Invoice ${inv.number} (${money(balance(inv))}) is due on ${inv.due_date}.`
      : stage === 0 ? `Invoice ${inv.number} (${money(balance(inv))}) is due today.`
      : `Invoice ${inv.number} (${money(balance(inv))}) is now ${stage} days overdue. Please arrange payment.`;
    const recipients = all<{ id: number }>(`SELECT id FROM users WHERE firm_id = ? AND role = 'firm_admin' AND status = 'active'`, [inv.firm_id]);
    for (const r of recipients) await notifyUser(r.id, 'invoice_chaser', stage > 0 ? `Overdue invoice ${inv.number}` : `Invoice ${inv.number} due`, msg, { link: `/solicitor/invoices/${inv.id}` });
    sent++;
  }
  return sent;
}

/** Record a fee owed to a doctor */
export function addDoctorFee(doctorId: number, caseId: number | null, item: string, description: string, amount: number) {
  if (amount <= 0) return;
  insert('INSERT INTO doctor_fee_entries (doctor_id, case_id, item, description, amount_pence) VALUES (?,?,?,?,?)', [doctorId, caseId, item, description, amount]);
}

/** Generate self-billing statements for all unbilled doctor fees up to periodEnd */
export async function generateStatements(periodStart: string, periodEnd: string): Promise<number> {
  const doctors = all<{ doctor_id: number }>(`SELECT DISTINCT doctor_id FROM doctor_fee_entries WHERE statement_id IS NULL AND date(created_at) <= ?`, [periodEnd]);
  let n = 0;
  for (const d of doctors) {
    const entries = all<{ id: number; amount_pence: number }>(`SELECT id, amount_pence FROM doctor_fee_entries WHERE doctor_id = ? AND statement_id IS NULL AND date(created_at) <= ?`, [d.doctor_id, periodEnd]);
    const total = entries.reduce((s, e) => s + e.amount_pence, 0);
    const id = insert('INSERT INTO doctor_statements (number, doctor_id, period_start, period_end, total_pence) VALUES (?,?,?,?,?)', [nextNumber(getSetting('statement_prefix'), 'doctor_statements'), d.doctor_id, periodStart, periodEnd, total]);
    for (const e of entries) run('UPDATE doctor_fee_entries SET statement_id = ? WHERE id = ?', [id, e.id]);
    await notifyUser(d.doctor_id, 'statement_issued', 'New fee statement', `Your self-billing statement for ${periodStart} to ${periodEnd} totals ${money(total)}.`, { link: `/doctor/statements/${id}` });
    n++;
  }
  return n;
}
