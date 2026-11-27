import { all, get, insert, run, tx } from './db';
import { getNum } from './settings';
import { addDays, addMinutesLocal, nowLocal, randomToken, sha256, utcPlus, fmtDateTime } from './util';
import { addEvent, setStatus, specialty } from './cases';
import { notifyFirm, notifyPatient, notifyUser, notifyStaff } from './notify';
import { addCharge } from './finance';
import { audit } from './audit';

export type SlotRow = { id: number; session_id: number; doctor_id: number; venue_id: number; start_at: string; end_at: string; status: string; venue_name?: string; venue_address?: string; doctor_name?: string };

/** Create an availability session and cut it into appointment slots */
export function createSession(doctorId: number, venueId: number, date: string, start: string, end: string, specialtyId: number | null, createdBy: number) {
  const spec = specialtyId ? specialty(specialtyId) : null;
  const len = spec?.slot_minutes || 45;
  const buf = spec?.buffer_minutes ?? 15;
  return tx(() => {
    const sid = insert('INSERT INTO availability_sessions (doctor_id, venue_id, date, start_time, end_time, created_by) VALUES (?,?,?,?,?,?)', [doctorId, venueId, date, start, end, createdBy]);
    let t = `${date}T${start}`;
    const endAt = `${date}T${end}`;
    let n = 0;
    while (addMinutesLocal(t, len) <= endAt) {
      insert('INSERT INTO slots (session_id, doctor_id, venue_id, start_at, end_at) VALUES (?,?,?,?,?)', [sid, doctorId, venueId, t, addMinutesLocal(t, len)]);
      n++;
      t = addMinutesLocal(t, len + buf);
    }
    return { sessionId: sid, slots: n };
  });
}

export function bookingWindowEnd(turnaround: string): string {
  const weeks = getNum(turnaround === 'urgent' ? 'urgent_booking_weeks' : 'standard_booking_weeks');
  return addDays(nowLocal().slice(0, 10), weeks * 7) + 'T23:59';
}

export function openSlotsForCase(caseId: number): SlotRow[] {
  const c = get<{ doctor_id: number; turnaround: string }>('SELECT doctor_id, turnaround FROM cases WHERE id = ?', [caseId]);
  if (!c?.doctor_id) return [];
  const from = addMinutesLocal(nowLocal(), 12 * 60); // at least 12 hours' notice
  return all<SlotRow>(`SELECT s.*, v.name AS venue_name, v.address AS venue_address FROM slots s JOIN venues v ON v.id = s.venue_id
    WHERE s.doctor_id = ? AND s.status = 'open' AND s.start_at >= ? AND s.start_at <= ? ORDER BY s.start_at`, [c.doctor_id, from, bookingWindowEnd(c.turnaround)]);
}

export function activeAppointment(caseId: number) {
  return get<{ id: number; doctor_id: number; slot_id: number; start_at: string; end_at: string; status: string; venue_id: number; venue_name: string; venue_address: string; venue_postcode: string; doctor_name: string; booked_by: string }>(
    `SELECT a.*, v.name AS venue_name, v.address AS venue_address, v.postcode AS venue_postcode, u.name AS doctor_name FROM appointments a
     JOIN venues v ON v.id = a.venue_id JOIN users u ON u.id = a.doctor_id WHERE a.case_id = ? AND a.status IN ('booked','attended') ORDER BY a.id DESC LIMIT 1`, [caseId]);
}

export async function bookSlot(caseId: number, slotId: number, bookedBy: 'patient' | 'admin', actor: { userId?: number | null; label: string }) {
  const slot = get<SlotRow>('SELECT * FROM slots WHERE id = ?', [slotId]);
  const c = get<{ doctor_id: number; status: string; turnaround: string }>('SELECT doctor_id, status, turnaround FROM cases WHERE id = ?', [caseId]);
  if (!slot || !c) throw new Error('Slot not found');
  if (slot.status !== 'open') throw new Error('That slot has just been taken. Please choose another.');
  if (slot.doctor_id !== c.doctor_id) throw new Error('Slot does not belong to the allocated doctor');
  if (bookedBy === 'patient' && slot.start_at > bookingWindowEnd(c.turnaround)) throw new Error('That date is outside the booking window for this case.');
  const previous = activeAppointment(caseId);
  tx(() => {
    if (previous && previous.status === 'booked') {
      run(`UPDATE appointments SET status = 'cancelled' WHERE id = ?`, [previous.id]);
      if (previous.slot_id) run(`UPDATE slots SET status = 'open' WHERE id = ?`, [previous.slot_id]);
    }
    run(`UPDATE slots SET status = 'booked' WHERE id = ?`, [slotId]);
    insert('INSERT INTO appointments (case_id, slot_id, doctor_id, venue_id, start_at, end_at, booked_by) VALUES (?,?,?,?,?,?,?)', [caseId, slotId, slot.doctor_id, slot.venue_id, slot.start_at, slot.end_at, bookedBy]);
    setStatus(caseId, 'booked');
  });
  const v = get<{ name: string; address: string; postcode: string }>('SELECT name, address, postcode FROM venues WHERE id = ?', [slot.venue_id])!;
  const when = fmtDateTime(slot.start_at);
  addEvent(caseId, 'booking', `${previous ? 'Appointment changed' : 'Appointment booked'} for ${when} at ${v.name} (by ${bookedBy}).`, { userId: actor.userId, actor: actor.label });
  audit({ userId: actor.userId, actor: actor.label, action: previous ? 'appointment.rebooked' : 'appointment.booked', entity: 'case', entityId: caseId, details: { slotId } });
  await notifyPatient(caseId, 'appointment_confirmed', 'Your appointment is confirmed',
    `Your medical appointment is booked for ${when} at ${v.name}, ${v.address} ${v.postcode || ''}.\nPlease bring photo ID. You can view or change your booking using your secure link.`,
    undefined, `Medicolex: appointment confirmed ${when} at ${v.name}. Bring photo ID.`);
  await notifyFirm(caseId, 'appointment_booked', 'Appointment booked', `An appointment has been booked for ${when} at ${v.name}.`, `/solicitor/cases/${caseId}`);
  await notifyUser(slot.doctor_id, 'appointment_booked', 'New appointment booked', `A new appointment has been booked for ${when} at ${v.name}.`, { link: `/doctor/cases/${caseId}`, caseId });
}

export async function cancelAppointment(caseId: number, actor: { userId?: number | null; label: string }, reason = '') {
  const a = activeAppointment(caseId);
  if (!a || a.status !== 'booked') return;
  tx(() => {
    run(`UPDATE appointments SET status = 'cancelled' WHERE id = ?`, [a.id]);
    if (a.slot_id) run(`UPDATE slots SET status = 'open' WHERE id = ?`, [a.slot_id]);
    setStatus(caseId, 'awaiting_booking');
  });
  addEvent(caseId, 'booking', `Appointment on ${fmtDateTime(a.start_at)} cancelled${reason ? ': ' + reason : ''}.`, { userId: actor.userId, actor: actor.label });
  audit({ userId: actor.userId, actor: actor.label, action: 'appointment.cancelled', entity: 'case', entityId: caseId });
  await notifyUser(a.doctor_id, 'appointment_cancelled', 'Appointment cancelled', `The appointment on ${fmtDateTime(a.start_at)} has been cancelled.`, { link: `/doctor/cases/${caseId}`, caseId });
  await notifyFirm(caseId, 'appointment_cancelled', 'Appointment cancelled', `The appointment on ${fmtDateTime(a.start_at)} has been cancelled and needs rebooking.`, `/solicitor/cases/${caseId}`);
}

/** Create a patient magic link and return the raw token (sent by email and SMS) */
export function createMagicLink(caseId: number): string {
  const token = randomToken(24);
  run('UPDATE magic_links SET revoked = 1 WHERE case_id = ? AND revoked = 0', [caseId]);
  insert('INSERT INTO magic_links (case_id, token_hash, expires_at) VALUES (?,?,?)', [caseId, sha256(token), utcPlus(getNum('magic_link_days') * 24 * 60)]);
  return token;
}

export async function sendPatientLink(caseId: number, reason: 'initial' | 'reminder' | 'rebook' = 'initial') {
  const token = createMagicLink(caseId);
  const link = `/p/${token}`;
  const subj = reason === 'rebook' ? 'Please rebook your appointment' : reason === 'reminder' ? 'Reminder: please book your appointment' : 'Book your medical appointment';
  const body = reason === 'rebook'
    ? 'We are sorry we missed you at your appointment. Please use your secure link to choose a new date and time.'
    : 'Your solicitor has asked Medicolex to arrange an independent medical examination for your claim. Please use your secure link to confirm your details, give your consent and choose an appointment. You will be asked for your date of birth.';
  await notifyPatient(caseId, `patient_link_${reason}`, subj, body, link, `Medicolex: ${subj}. Use your secure link (you'll need your date of birth):`);
  return token;
}

export async function markAttendance(caseId: number, outcome: 'attended' | 'dna', actor: { userId: number; label: string }) {
  const a = activeAppointment(caseId);
  if (!a) throw new Error('No appointment to update');
  run('UPDATE appointments SET status = ? WHERE id = ?', [outcome, a.id]);
  if (outcome === 'attended') {
    run(`UPDATE cases SET status = 'attended', attended_at = ? WHERE id = ?`, [nowLocal(), caseId]);
    addEvent(caseId, 'attendance', 'Claimant attended the examination.', { userId: actor.userId, actor: actor.label });
    audit({ userId: actor.userId, actor: actor.label, action: 'appointment.attended', entity: 'case', entityId: caseId });
    return;
  }
  const c = get<{ dna_count: number; firm_id: number; specialty_id: number }>('SELECT dna_count, firm_id, specialty_id FROM cases WHERE id = ?', [caseId])!;
  const dnaCount = c.dna_count + 1;
  const threshold = getNum('dna_hold_threshold') || 2;
  run('UPDATE cases SET dna_count = ? WHERE id = ?', [dnaCount, caseId]);
  const { priceFor } = await import('./cases');
  const fee = priceFor(c.firm_id, c.specialty_id, 'dna');
  addCharge(caseId, 'dna', `Did-not-attend fee (${fmtDateTime(a.start_at)})`, fee.amount);
  addEvent(caseId, 'dna', `Claimant did not attend on ${fmtDateTime(a.start_at)}. DNA fee applied.`, { userId: actor.userId, actor: actor.label });
  audit({ userId: actor.userId, actor: actor.label, action: 'appointment.dna', entity: 'case', entityId: caseId, details: { dnaCount } });
  if (dnaCount >= threshold) {
    run(`UPDATE cases SET status = 'on_hold', prev_status = 'awaiting_booking', hold_reason = ? WHERE id = ?`, [`${dnaCount} missed appointments`, caseId]);
    addEvent(caseId, 'hold', `Case put on hold after ${dnaCount} missed appointments. Please contact Medicolex.`);
    await notifyStaff('case_on_hold', 'Case on hold after repeated DNA', `A case has been put on hold after ${dnaCount} missed appointments.`, { link: `/admin/cases/${caseId}`, caseId });
  } else {
    setStatus(caseId, 'dna');
    await sendPatientLink(caseId, 'rebook');
  }
  await notifyFirm(caseId, 'dna', 'Claimant did not attend', `Your client did not attend the appointment on ${fmtDateTime(a.start_at)}. A did-not-attend fee has been added to the case. ${dnaCount >= threshold ? 'The case is now on hold.' : 'A rebooking link has been sent to your client.'}`, `/solicitor/cases/${caseId}`);
  await notifyStaff('dna', 'DNA recorded', `A did-not-attend has been recorded.`, { link: `/admin/cases/${caseId}`, caseId });
}
