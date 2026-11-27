'use server';
import { redirect } from 'next/navigation';
import { requireStaff, hashPassword } from './auth';
import { all, get, insert, run, tx } from './db';
import { addEvent, getCase, setStatus, REQUEST_TYPES, priceFor } from './cases';
import { bookSlot, cancelAppointment, markAttendance, sendPatientLink, createSession as createAvailability } from './booking';
import { qaDecision, releaseReport, getReport } from './reports';
import { recordPayment, issueCreditNote, markSettled, runMonthlyInvoicing, generateStatements, refreshInvoiceStatus } from './finance';
import { runAllJobs } from './jobs';
import { inviteUser } from './invite';
import { setSetting, getNum } from './settings';
import { saveUpload } from './storage';
import { notifyFirm, notifyUser } from './notify';
import { createCase } from './new-case';
import { audit } from './audit';
import { guard } from './flash';
import { COMMON_QA } from './specialty-config';
import { specConfig, specialty } from './cases';
import { addDays, int, str, toPence, todayLocal, utcPlus, nowUtc, fmtDateTime } from './util';

const dev = () => process.env.DEV_SHOW_CODES === 'true';
const caseUrl = (id: number, tab = 'overview') => `/admin/cases/${id}?tab=${tab}`;

// ---------------- Cases ----------------
export async function adminCreateCaseAction(_prev: unknown, fd: FormData) {
  const u = await requireStaff();
  const firmId = int(fd, 'firm_id'), fe = int(fd, 'fee_earner_id');
  if (!get('SELECT 1 FROM users WHERE id = ? AND firm_id = ?', [fe, firmId])) return { error: 'Choose a fee-earner at the selected firm.' };
  const r = await createCase(fd, firmId, fe, u);
  if (r.id) redirect(`/admin/cases/${r.id}?ok=` + encodeURIComponent('Case created.'));
  return r;
}

export async function allocateAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  const back = str(fd, 'back') || caseUrl(caseId);
  await guard(back, async () => {
    const c = getCase(caseId);
    if (!c || !['awaiting_allocation'].includes(c.status)) throw new Error('This case is not waiting for allocation.');
    const doctorId = int(fd, 'doctor_id');
    const d = get<{ id: number; name: string; status: string; indemnity_expiry: string | null }>(`SELECT u.id, u.name, u.status, d.indemnity_expiry FROM users u JOIN doctors d ON d.user_id = u.id WHERE u.id = ? AND u.role = 'doctor'`, [doctorId]);
    if (!d || d.status !== 'active') throw new Error('Choose an active doctor.');
    if (!get('SELECT 1 FROM doctor_specialties WHERE doctor_id = ? AND specialty_id = ?', [doctorId, c.specialty_id])) throw new Error(`${d.name} is not set up for ${c.specialty_name}.`);
    if (!d.indemnity_expiry || d.indemnity_expiry < todayLocal()) throw new Error(`${d.name}'s indemnity insurance has expired or is missing.`);
    const expired = get<{ label: string }>(`SELECT COALESCE(label, doc_type) AS label FROM doctor_documents WHERE doctor_id = ? AND expiry_date IS NOT NULL AND expiry_date < ? AND doc_type != 'indemnity'`, [doctorId, todayLocal()]);
    if (expired) throw new Error(`${d.name} has an expired document (${expired.label}).`);
    const hours = getNum('offer_expiry_hours') || 24;
    insert('INSERT INTO offers (case_id, doctor_id, expires_at) VALUES (?,?,?)', [caseId, doctorId, utcPlus(hours * 60)]);
    run(`UPDATE cases SET status = 'offered', doctor_id = ? WHERE id = ?`, [doctorId, caseId]);
    addEvent(caseId, 'offer', `Case offered to ${d.name} (expires in ${hours} hours).`, { userId: u.id, actor: u.name, internal: true });
    audit({ userId: u.id, actor: u.email, action: 'case.allocated', entity: 'case', entityId: caseId, details: { doctorId } });
    await notifyUser(doctorId, 'case_offered', `New case offer – ${c.specialty_name}${c.turnaround === 'urgent' ? ' (urgent)' : ''}`, `Medicolex has offered you a ${c.specialty_name} case (${c.reference}). Please accept or decline within ${hours} hours.`, { link: '/doctor/offers', caseId, sms: true });
    return `Offered to ${d.name}.`;
  });
}

export async function withdrawOfferAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId), () => {
    run(`UPDATE offers SET status = 'withdrawn', responded_at = ? WHERE case_id = ? AND status = 'pending'`, [nowUtc(), caseId]);
    run(`UPDATE cases SET status = 'awaiting_allocation', doctor_id = NULL WHERE id = ? AND status = 'offered'`, [caseId]);
    addEvent(caseId, 'offer', 'Offer withdrawn by Medicolex.', { userId: u.id, actor: u.name, internal: true });
    return 'Offer withdrawn.';
  });
}

export async function holdCaseAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  const op = str(fd, 'op');
  await guard(caseUrl(caseId), async () => {
    const c = getCase(caseId)!;
    const reason = str(fd, 'reason');
    if (op === 'hold') {
      if (!reason) throw new Error('Give a reason.');
      run(`UPDATE cases SET prev_status = status, status = 'on_hold', hold_reason = ? WHERE id = ?`, [reason, caseId]);
      addEvent(caseId, 'hold', `Case put on hold: ${reason}`, { userId: u.id, actor: 'Medicolex' });
      await notifyFirm(caseId, 'case_on_hold', `Case on hold – ${c.reference}`, `Your case has been put on hold: ${reason}`, `/solicitor/cases/${caseId}`);
    } else if (op === 'resume') {
      const back = c.prev_status && c.prev_status !== 'on_hold' ? c.prev_status : 'awaiting_allocation';
      run(`UPDATE cases SET status = ?, hold_reason = NULL, prev_status = NULL, dna_count = CASE WHEN ? = 'awaiting_booking' THEN 0 ELSE dna_count END WHERE id = ?`, [back, back, caseId]);
      addEvent(caseId, 'resume', 'Case taken off hold.', { userId: u.id, actor: 'Medicolex' });
      if (back === 'awaiting_booking') await sendPatientLink(caseId, 'rebook');
    } else if (op === 'cancel') {
      if (!reason) throw new Error('Give a reason.');
      tx(() => {
        run(`UPDATE offers SET status = 'withdrawn' WHERE case_id = ? AND status = 'pending'`, [caseId]);
        const a = get<{ id: number; slot_id: number }>(`SELECT id, slot_id FROM appointments WHERE case_id = ? AND status = 'booked'`, [caseId]);
        if (a) { run(`UPDATE appointments SET status = 'cancelled' WHERE id = ?`, [a.id]); run(`UPDATE slots SET status = 'open' WHERE id = ?`, [a.slot_id]); }
        run(`UPDATE cases SET status = 'cancelled', hold_reason = ? WHERE id = ?`, [reason, caseId]);
        run('UPDATE magic_links SET revoked = 1 WHERE case_id = ?', [caseId]);
      });
      addEvent(caseId, 'cancelled', `Case cancelled: ${reason}`, { userId: u.id, actor: 'Medicolex' });
      await notifyFirm(caseId, 'case_cancelled', `Case cancelled – ${c.reference}`, `The case has been cancelled: ${reason}`, `/solicitor/cases/${caseId}`);
      if (c.doctor_id) await notifyUser(c.doctor_id, 'case_cancelled', `Case cancelled – ${c.reference}`, 'A case allocated to you has been cancelled.', { link: `/doctor/cases/${caseId}`, caseId });
    } else if (op === 'restrict') {
      run(`UPDATE cases SET prev_status = status, status = 'on_hold', hold_reason = 'Processing restricted at the claimant''s request (UK GDPR Art. 18)' WHERE id = ?`, [caseId]);
      run('UPDATE magic_links SET revoked = 1 WHERE case_id = ?', [caseId]);
      addEvent(caseId, 'restrict', 'Processing restricted at the claimant\'s request.', { userId: u.id, actor: 'Medicolex' });
    }
    audit({ userId: u.id, actor: u.email, action: `case.${op}`, entity: 'case', entityId: caseId, details: { reason } });
    return 'Case updated.';
  });
}

export async function editCaseAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId), () => {
    const c = getCase(caseId)!;
    run('UPDATE claimants SET first_name=?, last_name=?, dob=?, address=?, postcode=?, phone=?, email=?, nhs_number=?, hand_dominance=?, occupation=? WHERE id = ?', [
      str(fd, 'first_name'), str(fd, 'last_name'), str(fd, 'dob'), str(fd, 'address'), str(fd, 'postcode'), str(fd, 'phone'), str(fd, 'email'), str(fd, 'nhs_number') || null, str(fd, 'hand_dominance'), str(fd, 'occupation'), c.claimant_id]);
    run('UPDATE cases SET solicitor_ref=?, incident_date=?, injured_side=?, injury_description=?, turnaround=?, special_requirements=?, target_appointment_by=?, target_release_by=?, price_pence=? WHERE id = ?', [
      str(fd, 'solicitor_ref'), str(fd, 'incident_date'), str(fd, 'injured_side'), str(fd, 'injury_description'), str(fd, 'turnaround'), str(fd, 'special_requirements'), str(fd, 'target_appointment_by'), str(fd, 'target_release_by'), toPence(fd.get('price')), caseId]);
    audit({ userId: u.id, actor: u.email, action: 'case.edited', entity: 'case', entityId: caseId });
    addEvent(caseId, 'edit', 'Case details updated by Medicolex.', { userId: u.id, actor: u.name, internal: true });
    return 'Case details saved.';
  });
}

export async function resendLinkAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId), async () => {
    const token = await sendPatientLink(caseId, 'initial');
    addEvent(caseId, 'link', 'New patient booking link sent by email and SMS.', { userId: u.id, actor: u.name, internal: true });
    audit({ userId: u.id, actor: u.email, action: 'magic_link.sent', entity: 'case', entityId: caseId });
    return `New link sent to the claimant.${dev() ? ' Development link: /p/' + token : ''}`;
  });
}

export async function adminBookAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId, 'appointment'), async () => {
    const c = getCase(caseId)!;
    if (!['awaiting_booking', 'booked', 'dna'].includes(c.status)) throw new Error('This case cannot be booked in its current status.');
    await bookSlot(caseId, int(fd, 'slot_id'), 'admin', { userId: u.id, label: u.name });
    return 'Appointment booked. Confirmation sent to the claimant, solicitor and doctor.';
  });
}
export async function adminCancelApptAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId, 'appointment'), async () => { await cancelAppointment(caseId, { userId: u.id, label: u.name }, str(fd, 'reason')); return 'Appointment cancelled.'; });
}
export async function adminAttendanceAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId, 'appointment'), async () => { await markAttendance(caseId, str(fd, 'outcome') === 'dna' ? 'dna' : 'attended', { userId: u.id, label: u.name }); return 'Attendance recorded.'; });
}
export async function adminSettleAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId, 'finance'), async () => { await markSettled(caseId, str(fd, 'settled'), u.id, u.email); return 'Claim marked as settled.'; });
}
export async function addChargeAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId, 'finance'), async () => {
    const { addCharge } = await import('./finance');
    const amount = toPence(fd.get('amount'));
    if (amount <= 0) throw new Error('Enter an amount.');
    addCharge(caseId, 'other', str(fd, 'description') || 'Additional charge', amount);
    audit({ userId: u.id, actor: u.email, action: 'charge.added', entity: 'case', entityId: caseId, details: { amount } });
    return 'Charge added. It will appear on the next invoice.';
  });
}
export async function invoiceNowAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id');
  await guard(caseUrl(caseId, 'finance'), async () => {
    const { createInvoice } = await import('./finance');
    const c = getCase(caseId)!;
    const ids = all<{ id: number }>('SELECT id FROM charges WHERE case_id = ? AND invoice_id IS NULL', [caseId]).map((r) => r.id);
    const inv = createInvoice(c.firm_id, ids, caseId);
    if (!inv) throw new Error('There are no uninvoiced charges.');
    audit({ userId: u.id, actor: u.email, action: 'invoice.created', entity: 'invoice', entityId: inv });
    await notifyFirm(caseId, 'invoice_issued', 'New invoice issued', 'A new invoice has been issued for your case.', `/solicitor/invoices/${inv}`);
    return 'Invoice raised.';
  });
}

// ---------------- QA, release, requests ----------------
export async function qaAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id'), reportId = int(fd, 'report_id');
  await guard(`${caseUrl(caseId, 'report')}&r=${reportId}`, async () => {
    const outcome = str(fd, 'outcome') === 'approved' ? 'approved' : 'returned';
    const c = getCase(caseId)!;
    const items = [...COMMON_QA, ...specConfig(specialty(c.specialty_id)).qa];
    const checklist = Object.fromEntries(items.map((q) => [q.key, !!fd.get(`qa_${q.key}`)]));
    if (outcome === 'approved' && Object.values(checklist).some((v) => !v)) throw new Error('Tick every checklist item before approving, or return the report with comments.');
    if (outcome === 'returned' && !str(fd, 'comments')) throw new Error('Add comments for the expert when returning a report.');
    await qaDecision(reportId, outcome, checklist, str(fd, 'comments'), u.id, u.name);
    return outcome === 'approved' ? 'Approved. The expert has been asked to sign.' : 'Returned to the expert with comments.';
  });
}
export async function releaseAction(fd: FormData) {
  const u = await requireStaff();
  const caseId = int(fd, 'case_id'), reportId = int(fd, 'report_id');
  await guard(`${caseUrl(caseId, 'report')}&r=${reportId}`, async () => { await releaseReport(reportId, u.id, u.name); return 'Report released to the solicitor.'; });
}
export async function requestDecisionAction(fd: FormData) {
  const u = await requireStaff();
  const reqId = int(fd, 'request_id');
  const back = str(fd, 'back') || '/admin/requests';
  await guard(back, async () => {
    const req = get<{ id: number; case_id: number; type: string; status: string }>('SELECT * FROM post_requests WHERE id = ?', [reqId]);
    if (!req || req.status !== 'submitted') throw new Error('This request has already been handled.');
    const c = getCase(req.case_id)!;
    if (str(fd, 'decision') === 'reject') {
      run(`UPDATE post_requests SET status = 'rejected', admin_note = ? WHERE id = ?`, [str(fd, 'note'), reqId]);
      addEvent(c.id, 'request', `${REQUEST_TYPES[req.type]} declined by Medicolex: ${str(fd, 'note')}`, { userId: u.id, actor: 'Medicolex' });
      const open = get(`SELECT 1 FROM post_requests WHERE case_id = ? AND status IN ('submitted','with_doctor','answered')`, [c.id]);
      if (!open && c.status === 'post_report') setStatus(c.id, 'invoiced');
      await notifyFirm(c.id, 'request_rejected', `Request declined – ${c.reference}`, `Your ${REQUEST_TYPES[req.type].toLowerCase()} could not be accepted: ${str(fd, 'note')}`, `/solicitor/cases/${c.id}?tab=report`);
      return 'Request declined.';
    }
    const fee = req.type === 'amendment' ? 0 : fd.get('fee') !== null && str(fd, 'fee') !== '' ? toPence(fd.get('fee')) : priceFor(c.firm_id, c.specialty_id, req.type).amount;
    run(`UPDATE post_requests SET status = 'with_doctor', fee_pence = ?, admin_note = ? WHERE id = ?`, [fee, str(fd, 'note') || null, reqId]);
    if (req.type === 'reexam') { run(`UPDATE cases SET status = 'post_report' WHERE id = ?`, [c.id]); }
    addEvent(c.id, 'request', `${REQUEST_TYPES[req.type]} passed to the expert${fee ? ` (fee ${(fee / 100).toFixed(2)})` : ''}.`, { userId: u.id, actor: 'Medicolex' });
    audit({ userId: u.id, actor: u.email, action: 'request.passed', entity: 'request', entityId: reqId, details: { fee } });
    if (c.doctor_id) await notifyUser(c.doctor_id, 'request_with_doctor', `${REQUEST_TYPES[req.type]} – ${c.reference}`, `The solicitor has raised ${REQUEST_TYPES[req.type].toLowerCase()} on a report you wrote. Please respond in the portal.`, { link: `/doctor/cases/${c.id}?tab=report`, caseId: c.id });
    return 'Passed to the expert.';
  });
}

// ---------------- Firms ----------------
export async function firmStatusAction(fd: FormData) {
  const u = await requireStaff();
  const firmId = int(fd, 'firm_id');
  await guard(`/admin/firms/${firmId}`, async () => {
    const status = str(fd, 'status');
    if (!['approved', 'suspended', 'pending'].includes(status)) throw new Error('Bad status.');
    run('UPDATE firms SET status = ? WHERE id = ?', [status, firmId]);
    if (status === 'approved') {
      run(`UPDATE users SET status = 'active' WHERE firm_id = ? AND status = 'disabled' AND password_hash IS NOT NULL AND role = 'firm_admin' AND last_login_at IS NULL`, [firmId]);
      for (const a of all<{ id: number }>(`SELECT id FROM users WHERE firm_id = ? AND role = 'firm_admin' AND status = 'active'`, [firmId]))
        await notifyUser(a.id, 'firm_approved', 'Your firm is approved', 'Your firm has been approved. You can now sign in and send instructions to Medicolex.', { link: '/solicitor' });
    }
    audit({ userId: u.id, actor: u.email, action: `firm.${status}`, entity: 'firm', entityId: firmId });
    return `Firm ${status}.`;
  });
}
export async function updateFirmAction(fd: FormData) {
  const u = await requireStaff();
  const firmId = int(fd, 'firm_id');
  await guard(`/admin/firms/${firmId}`, () => {
    run('UPDATE firms SET name=?, sra_number=?, address=?, postcode=?, phone=?, billing_name=?, billing_email=?, payment_terms=?, payment_days=?, invoice_mode=?, long_stop_months=? WHERE id = ?', [
      str(fd, 'name'), str(fd, 'sra_number'), str(fd, 'address'), str(fd, 'postcode'), str(fd, 'phone'), str(fd, 'billing_name'), str(fd, 'billing_email'),
      str(fd, 'payment_terms') === 'deferred' ? 'deferred' : 'on_delivery', int(fd, 'payment_days') || 30, str(fd, 'invoice_mode') === 'monthly' ? 'monthly' : 'per_report', int(fd, 'long_stop_months') || 24, firmId]);
    audit({ userId: u.id, actor: u.email, action: 'firm.updated', entity: 'firm', entityId: firmId });
    return 'Firm saved.';
  });
}
export async function firmPricesAction(fd: FormData) {
  const u = await requireStaff();
  const firmId = int(fd, 'firm_id');
  await guard(`/admin/firms/${firmId}`, () => {
    for (const p of all<{ id: number }>('SELECT id FROM price_items')) {
      const v = str(fd, `p_${p.id}`);
      if (v === '') run('DELETE FROM firm_prices WHERE firm_id = ? AND price_item_id = ?', [firmId, p.id]);
      else run('INSERT INTO firm_prices (firm_id, price_item_id, amount_pence) VALUES (?,?,?) ON CONFLICT(firm_id, price_item_id) DO UPDATE SET amount_pence = excluded.amount_pence', [firmId, p.id, toPence(v)]);
    }
    audit({ userId: u.id, actor: u.email, action: 'firm.prices_updated', entity: 'firm', entityId: firmId });
    return 'Firm prices saved.';
  });
}
export async function inviteFirmUserAction(fd: FormData) {
  const u = await requireStaff();
  const firmId = int(fd, 'firm_id');
  await guard(`/admin/firms/${firmId}`, async () => {
    const r = await inviteUser({ email: str(fd, 'email'), name: str(fd, 'name'), phone: str(fd, 'phone'), role: str(fd, 'role') === 'firm_admin' ? 'firm_admin' : 'fee_earner', firmId });
    audit({ userId: u.id, actor: u.email, action: 'user.invited', entity: 'user', entityId: r.id });
    return `Invitation sent.${dev() ? ' Development link: ' + r.link : ''}`;
  });
}
export async function userStatusAction(fd: FormData) {
  const u = await requireStaff();
  const back = str(fd, 'back') || '/admin/settings?tab=staff';
  await guard(back, () => {
    const id = int(fd, 'user_id');
    if (id === u.id) throw new Error('You cannot change your own status.');
    const status = str(fd, 'status') === 'active' ? 'active' : 'disabled';
    run('UPDATE users SET status = ? WHERE id = ?', [status, id]);
    if (status === 'disabled') run('DELETE FROM sessions WHERE user_id = ?', [id]);
    audit({ userId: u.id, actor: u.email, action: `user.${status}`, entity: 'user', entityId: id });
    return 'User updated.';
  });
}

// ---------------- Doctors ----------------
export async function inviteDoctorAction(fd: FormData) {
  const u = await requireStaff();
  let r: { id: number; link: string };
  try {
    r = await inviteUser({ email: str(fd, 'email'), name: str(fd, 'name'), phone: str(fd, 'phone'), role: 'doctor' });
  } catch (e: any) {
    redirect('/admin/doctors/new?err=' + encodeURIComponent(String(e?.message || e)));
  }
  run('INSERT OR IGNORE INTO doctors (user_id, title, gmc_number, qualifications, indemnity_expiry) VALUES (?,?,?,?,?)', [r.id, str(fd, 'title'), str(fd, 'gmc_number'), str(fd, 'qualifications'), str(fd, 'indemnity_expiry') || null]);
  for (const s of fd.getAll('specialties')) run('INSERT OR IGNORE INTO doctor_specialties VALUES (?,?)', [r.id, Number(s)]);
  for (const v of fd.getAll('venues')) run('INSERT OR IGNORE INTO doctor_venues VALUES (?,?)', [r.id, Number(v)]);
  for (const s of fd.getAll('specialties')) for (const [item, amt] of [['report', 45000], ['part35', 9000], ['addendum', 18000], ['reexam', 27000], ['dna', 5000]] as const)
    run('INSERT OR IGNORE INTO doctor_fee_rates VALUES (?,?,?,?)', [r.id, Number(s), item, amt]);
  audit({ userId: u.id, actor: u.email, action: 'doctor.invited', entity: 'user', entityId: r.id });
  redirect(`/admin/doctors/${r.id}?ok=` + encodeURIComponent(`Invitation sent.${dev() ? ' Development link: ' + r.link : ''}`));
}
export async function updateDoctorAction(fd: FormData) {
  const u = await requireStaff();
  const id = int(fd, 'doctor_id');
  await guard(`/admin/doctors/${id}`, () => {
    run('UPDATE users SET name = ?, phone = ? WHERE id = ?', [str(fd, 'name'), str(fd, 'phone'), id]);
    run(`UPDATE doctors SET title=?, gmc_number=?, qualifications=?, ml_training=?, indemnity_provider=?, indemnity_expiry=?, bank_name=?, bank_sort_code=?, bank_account=?, bio=? WHERE user_id = ?`, [
      str(fd, 'title'), str(fd, 'gmc_number'), str(fd, 'qualifications'), str(fd, 'ml_training'), str(fd, 'indemnity_provider'), str(fd, 'indemnity_expiry') || null, str(fd, 'bank_name'), str(fd, 'bank_sort_code'), str(fd, 'bank_account'), str(fd, 'bio'), id]);
    run('DELETE FROM doctor_specialties WHERE doctor_id = ?', [id]);
    for (const s of fd.getAll('specialties')) run('INSERT INTO doctor_specialties VALUES (?,?)', [id, Number(s)]);
    run('DELETE FROM doctor_venues WHERE doctor_id = ?', [id]);
    for (const v of fd.getAll('venues')) run('INSERT INTO doctor_venues VALUES (?,?)', [id, Number(v)]);
    for (const [k, v] of fd.entries()) {
      const m = /^rate_(\d+)_(\w+)$/.exec(k);
      if (m && typeof v === 'string' && v !== '') run('INSERT INTO doctor_fee_rates VALUES (?,?,?,?) ON CONFLICT(doctor_id, specialty_id, item) DO UPDATE SET amount_pence = excluded.amount_pence', [id, Number(m[1]), m[2], toPence(v)]);
    }
    audit({ userId: u.id, actor: u.email, action: 'doctor.updated', entity: 'user', entityId: id });
    return 'Doctor saved.';
  });
}
export async function adminDoctorDocAction(fd: FormData) {
  const u = await requireStaff();
  const id = int(fd, 'doctor_id');
  await guard(`/admin/doctors/${id}`, async () => {
    const f = fd.get('file');
    if (!(f instanceof File) || !f.size) throw new Error('Choose a file.');
    const row = await saveUpload(f, u.id);
    const type = str(fd, 'doc_type') || 'other';
    insert('INSERT INTO doctor_documents (doctor_id, doc_type, label, file_id, expiry_date) VALUES (?,?,?,?,?)', [id, type, str(fd, 'label') || type, row.id, str(fd, 'expiry') || null]);
    if (type === 'indemnity' && str(fd, 'expiry')) run('UPDATE doctors SET indemnity_expiry = ? WHERE user_id = ?', [str(fd, 'expiry'), id]);
    return 'Document uploaded.';
  });
}

// ---------------- Calendar ----------------
export async function adminAddSessionAction(fd: FormData) {
  const u = await requireStaff();
  const back = str(fd, 'back') || '/admin/calendar';
  await guard(back, () => {
    const doctor = int(fd, 'doctor_id'), venue = int(fd, 'venue_id');
    const spec = get<{ specialty_id: number }>('SELECT specialty_id FROM doctor_specialties WHERE doctor_id = ? LIMIT 1', [doctor])?.specialty_id ?? null;
    if (str(fd, 'end') <= str(fd, 'start')) throw new Error('End time must be after start time.');
    const r = createAvailability(doctor, venue, str(fd, 'date'), str(fd, 'start'), str(fd, 'end'), spec, u.id);
    audit({ userId: u.id, actor: u.email, action: 'availability.added_by_admin', details: { doctor, venue, date: str(fd, 'date') } });
    return `${r.slots} slot(s) added.`;
  });
}
export async function adminToggleSlotAction(fd: FormData) {
  await requireStaff();
  const back = str(fd, 'back') || '/admin/calendar';
  await guard(back, () => {
    const s = get<{ status: string }>('SELECT status FROM slots WHERE id = ?', [int(fd, 'slot_id')]);
    if (!s || s.status === 'booked') throw new Error('Booked slots cannot be blocked. Move the appointment first.');
    run('UPDATE slots SET status = ? WHERE id = ?', [s.status === 'open' ? 'blocked' : 'open', int(fd, 'slot_id')]);
    return 'Slot updated.';
  });
}

// ---------------- Finance ----------------
export async function recordBankPaymentAction(fd: FormData) {
  const u = await requireStaff();
  const id = int(fd, 'invoice_id');
  await guard(`/admin/invoices/${id}`, async () => {
    const amount = toPence(fd.get('amount'));
    if (amount <= 0) throw new Error('Enter the amount received.');
    await recordPayment(id, amount, 'bank_transfer', str(fd, 'reference'), u.id, u.email);
    return 'Payment recorded.';
  });
}
export async function creditNoteAction(fd: FormData) {
  const u = await requireStaff();
  const id = int(fd, 'invoice_id');
  await guard(`/admin/invoices/${id}`, () => {
    const amount = toPence(fd.get('amount'));
    if (amount <= 0 || !str(fd, 'reason')) throw new Error('Enter an amount and a reason.');
    issueCreditNote(id, amount, str(fd, 'reason'), u.id, u.email);
    return 'Credit note issued.';
  });
}
export async function invoiceFlagsAction(fd: FormData) {
  const u = await requireStaff();
  const id = int(fd, 'invoice_id');
  await guard(`/admin/invoices/${id}`, () => {
    const op = str(fd, 'op');
    if (op === 'pause') run('UPDATE invoices SET chasers_paused = 1 - chasers_paused WHERE id = ?', [id]);
    if (op === 'void') { run(`UPDATE invoices SET status = 'void' WHERE id = ?`, [id]); run('UPDATE charges SET invoice_id = NULL WHERE invoice_id = ?', [id]); }
    if (op === 'due') { run('UPDATE invoices SET due_date = ? WHERE id = ?', [str(fd, 'due_date') || null, id]); refreshInvoiceStatus(id); }
    audit({ userId: u.id, actor: u.email, action: `invoice.${op}`, entity: 'invoice', entityId: id });
    return op === 'void' ? 'Invoice voided. Its charges are available to invoice again.' : 'Invoice updated.';
  });
}
export async function monthlyInvoicingAction() {
  const u = await requireStaff();
  await guard('/admin/invoices', async () => { const n = await runMonthlyInvoicing(); audit({ userId: u.id, actor: u.email, action: 'invoices.monthly_run' }); return `${n} monthly invoice(s) raised.`; });
}
export async function generateStatementsAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/doctor-fees', async () => {
    const end = str(fd, 'period_end') || todayLocal();
    const start = str(fd, 'period_start') || addDays(end, -30);
    const n = await generateStatements(start, end);
    audit({ userId: u.id, actor: u.email, action: 'statements.generated', details: { start, end } });
    return `${n} statement(s) issued.`;
  });
}
export async function statementPaidAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/doctor-fees', async () => {
    const id = int(fd, 'statement_id');
    run(`UPDATE doctor_statements SET status = 'paid', paid_at = ?, payment_reference = ? WHERE id = ?`, [todayLocal(), str(fd, 'reference'), id]);
    const s = get<{ doctor_id: number; number: string }>('SELECT doctor_id, number FROM doctor_statements WHERE id = ?', [id])!;
    await notifyUser(s.doctor_id, 'statement_paid', `Statement ${s.number} paid`, `Payment for statement ${s.number} has been sent.`, { link: `/doctor/statements/${id}` });
    audit({ userId: u.id, actor: u.email, action: 'statement.paid', entity: 'statement', entityId: id });
    return 'Statement marked as paid.';
  });
}

// ---------------- Settings ----------------
export async function saveSettingsAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/settings?tab=general', () => {
    if (u.role !== 'super_admin') throw new Error('Only the Super Admin can change settings.');
    for (const [k, v] of fd.entries()) if (k.startsWith('set_') && typeof v === 'string') setSetting(k.slice(4), v.replace(/\r\n/g, '\n'));
    if (fd.get('bump_consent')) {
      const cur = str(fd, 'set_consent_version') || '1';
      const parts = cur.split('.'); parts[parts.length - 1] = String(Number(parts[parts.length - 1]) + 1);
      setSetting('consent_version', parts.join('.'));
    }
    audit({ userId: u.id, actor: u.email, action: 'settings.updated' });
    return 'Settings saved.';
  });
}
export async function saveSpecialtyAction(fd: FormData) {
  const u = await requireStaff();
  const id = int(fd, 'specialty_id');
  await guard(`/admin/settings?tab=specialties&s=${id}`, () => {
    for (const k of ['report_template', 'exam_schema', 'questionnaire_schema', 'qa_checklist']) { try { JSON.parse(str(fd, k)); } catch { throw new Error(`${k.replace(/_/g, ' ')} is not valid JSON.`); } }
    run('UPDATE specialties SET name=?, active=?, slot_minutes=?, buffer_minutes=?, report_template=?, exam_schema=?, questionnaire_schema=?, qa_checklist=? WHERE id = ?', [
      str(fd, 'name'), fd.get('active') ? 1 : 0, int(fd, 'slot_minutes') || 45, int(fd, 'buffer_minutes'), str(fd, 'report_template'), str(fd, 'exam_schema'), str(fd, 'questionnaire_schema'), str(fd, 'qa_checklist'), id]);
    audit({ userId: u.id, actor: u.email, action: 'specialty.updated', entity: 'specialty', entityId: id });
    return 'Specialty saved.';
  });
}
export async function addSpecialtyAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/settings?tab=specialties', async () => {
    const code = str(fd, 'code').toUpperCase();
    if (!/^[A-Z]{2,4}$/.test(code)) throw new Error('Code must be 2–4 letters.');
    const cfg = await import('./specialty-config');
    const tpl = { ...cfg.SE_TEMPLATE, title: `Medico-legal report: ${str(fd, 'name')}` };
    const id = insert(`INSERT INTO specialties (code, name, active, report_template, exam_schema, questionnaire_schema, qa_checklist) VALUES (?,?,0,?,?,?,?)`,
      [code, str(fd, 'name'), JSON.stringify(tpl), JSON.stringify({ groups: [{ title: 'Examination', fields: [{ key: 'findings', label: 'Findings', type: 'bilateral_text' }] }] }), JSON.stringify({ sections: [] }), JSON.stringify([])]);
    const rt = insert('INSERT INTO report_types (specialty_id, name) VALUES (?,?)', [id, 'Full condition and prognosis report']);
    insert('INSERT INTO price_items (specialty_id, item, report_type_id, label, amount_pence) VALUES (?,?,?,?,?)', [id, 'report', rt, 'Full condition and prognosis report', 85000]);
    for (const [item, label, amt] of [['urgent', 'Urgent turnaround surcharge', 25000], ['dna', 'Did-not-attend fee', 15000], ['part35', 'Part 35 written questions', 15000], ['addendum', 'Addendum report', 30000], ['reexam', 'Re-examination', 45000], ['amendment', 'Factual-accuracy amendment', 0]] as const)
      insert('INSERT INTO price_items (specialty_id, item, label, amount_pence) VALUES (?,?,?,?)', [id, item, label, amt]);
    audit({ userId: u.id, actor: u.email, action: 'specialty.created', entity: 'specialty', entityId: id });
    return `${str(fd, 'name')} created (inactive). Configure its forms, then switch it on.`;
  });
}
export async function savePricesAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/settings?tab=pricing', () => {
    for (const [k, v] of fd.entries()) {
      const m = /^price_(\d+)$/.exec(k); if (m && typeof v === 'string') run('UPDATE price_items SET amount_pence = ? WHERE id = ?', [toPence(v), Number(m[1])]);
      const r = /^rt_(\d+)$/.exec(k); if (r && typeof v === 'string') run('UPDATE report_types SET name = ? WHERE id = ?', [v, Number(r[1])]);
    }
    for (const rt of all<{ id: number }>('SELECT id FROM report_types')) run('UPDATE report_types SET active = ? WHERE id = ?', [fd.get(`rta_${rt.id}`) ? 1 : 0, rt.id]);
    if (str(fd, 'new_rt_name') && int(fd, 'new_rt_specialty')) {
      const id = insert('INSERT INTO report_types (specialty_id, name) VALUES (?,?)', [int(fd, 'new_rt_specialty'), str(fd, 'new_rt_name')]);
      insert('INSERT INTO price_items (specialty_id, item, report_type_id, label, amount_pence) VALUES (?,?,?,?,?)', [int(fd, 'new_rt_specialty'), 'report', id, str(fd, 'new_rt_name'), toPence(fd.get('new_rt_price'))]);
    }
    audit({ userId: u.id, actor: u.email, action: 'prices.updated' });
    return 'Report types and prices saved.';
  });
}
export async function saveVenueAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/settings?tab=venues', () => {
    const id = int(fd, 'venue_id');
    if (id) run('UPDATE venues SET name=?, address=?, postcode=?, active=? WHERE id = ?', [str(fd, 'name'), str(fd, 'address'), str(fd, 'postcode'), fd.get('active') ? 1 : 0, id]);
    else insert('INSERT INTO venues (name, address, postcode) VALUES (?,?,?)', [str(fd, 'name'), str(fd, 'address'), str(fd, 'postcode')]);
    audit({ userId: u.id, actor: u.email, action: 'venue.saved', entity: 'venue', entityId: id || null });
    return 'Venue saved.';
  });
}
export async function saveTemplateAction(fd: FormData) {
  await requireStaff();
  await guard('/admin/settings?tab=templates', () => {
    const id = int(fd, 'template_id');
    if (fd.get('delete') && id) run('DELETE FROM message_templates WHERE id = ?', [id]);
    else if (id) run('UPDATE message_templates SET title = ?, body = ? WHERE id = ?', [str(fd, 'title'), str(fd, 'body'), id]);
    else insert('INSERT INTO message_templates (title, body) VALUES (?,?)', [str(fd, 'title'), str(fd, 'body')]);
    return 'Template saved.';
  });
}
export async function addStaffAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/settings?tab=staff', async () => {
    if (u.role !== 'super_admin') throw new Error('Only the Super Admin can add staff.');
    const role = str(fd, 'role');
    if (!['super_admin', 'case_manager', 'qa_reviewer', 'finance'].includes(role)) throw new Error('Choose a role.');
    const pw = str(fd, 'password');
    if (pw) {
      if (pw.length < 10) throw new Error('Password must be at least 10 characters.');
      const id = insert('INSERT INTO users (email, password_hash, name, phone, role) VALUES (?,?,?,?,?)', [str(fd, 'email').toLowerCase(), hashPassword(pw), str(fd, 'name'), str(fd, 'phone') || null, role]);
      audit({ userId: u.id, actor: u.email, action: 'staff.created', entity: 'user', entityId: id });
      return 'Staff user created.';
    }
    const r = await inviteUser({ email: str(fd, 'email'), name: str(fd, 'name'), phone: str(fd, 'phone'), role });
    audit({ userId: u.id, actor: u.email, action: 'staff.invited', entity: 'user', entityId: r.id });
    return `Invitation sent.${dev() ? ' Development link: ' + r.link : ''}`;
  });
}
export async function runJobsAction(fd: FormData) {
  const u = await requireStaff();
  await guard('/admin/settings?tab=jobs', async () => {
    const r = await runAllJobs({ forceMonthly: !!fd.get('monthly') });
    audit({ userId: u.id, actor: u.email, action: 'jobs.run', details: r });
    return 'Scheduled jobs ran: ' + Object.entries(r).map(([k, v]) => `${k} ${v}`).join(', ');
  });
}
void fmtDateTime; void getReport;
