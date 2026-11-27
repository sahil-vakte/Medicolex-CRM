import { all, get, run } from './db';
import { getNum, getSetting, setSetting } from './settings';
import { addDays, fmtDate, fmtDateTime, hoursUntil, nowLocal, nowUtc, todayLocal } from './util';
import { addEvent, setStatus, turnaroundRisk, type CaseRow } from './cases';
import { notifyFirm, notifyPatient, notifyStaff, notifyUser } from './notify';
import { sendPatientLink } from './booking';
import { runChasers, runMonthlyInvoicing, generateStatements } from './finance';
import { deleteFileData } from './storage';

/** Scheduled jobs. Run every 15 minutes via cron calling /api/cron?key=CRON_SECRET or `npm run jobs`. */
export async function runAllJobs(opts: { forceMonthly?: boolean } = {}) {
  const out: Record<string, number> = {};
  const now = nowUtc();
  const today = todayLocal();

  // 1. Expire doctor offers
  const expired = all<{ id: number; case_id: number; doctor_id: number }>(`SELECT * FROM offers WHERE status = 'pending' AND expires_at < ?`, [now]);
  for (const o of expired) {
    run(`UPDATE offers SET status = 'expired', responded_at = ? WHERE id = ?`, [now, o.id]);
    run(`UPDATE cases SET status = 'awaiting_allocation', doctor_id = NULL WHERE id = ? AND status = 'offered'`, [o.case_id]);
    addEvent(o.case_id, 'offer', 'Offer to the doctor expired without a response. Returned to the allocation queue.', { internal: true, actor: 'System' });
    await notifyStaff('offer_expired', 'Doctor offer expired', 'An offer expired and the case has returned to the allocation queue.', { link: `/admin/allocation`, caseId: o.case_id });
  }
  out.offersExpired = expired.length;

  // 2. Appointment reminders (72h and 24h)
  let reminders = 0;
  const appts = all<{ id: number; case_id: number; start_at: string; reminder72_sent: number; reminder24_sent: number; venue_name: string; venue_address: string }>(
    `SELECT a.*, v.name AS venue_name, v.address AS venue_address FROM appointments a JOIN venues v ON v.id = a.venue_id WHERE a.status = 'booked' AND a.start_at > ?`, [nowLocal()]);
  for (const a of appts) {
    const h = hoursUntil(a.start_at);
    const when = fmtDateTime(a.start_at);
    if (h <= 24 && !a.reminder24_sent) {
      run('UPDATE appointments SET reminder24_sent = 1, reminder72_sent = 1 WHERE id = ?', [a.id]);
      await notifyPatient(a.case_id, 'reminder_24h', 'Your appointment is tomorrow', `This is a reminder of your appointment on ${when} at ${a.venue_name}, ${a.venue_address}. Please bring photo ID.`, undefined, `Medicolex reminder: appointment ${when} at ${a.venue_name}. Bring photo ID.`);
      reminders++;
    } else if (h <= 72 && !a.reminder72_sent) {
      run('UPDATE appointments SET reminder72_sent = 1 WHERE id = ?', [a.id]);
      await notifyPatient(a.case_id, 'reminder_72h', 'Reminder of your appointment', `This is a reminder of your appointment on ${when} at ${a.venue_name}, ${a.venue_address}.`, undefined, `Medicolex reminder: appointment ${when} at ${a.venue_name}.`);
      reminders++;
    }
  }
  out.appointmentReminders = reminders;

  // 3. Doctor daily list for tomorrow (once a day)
  if (getSetting('last_daily_list') !== today) {
    const tomorrow = addDays(today, 1);
    const docs = all<{ doctor_id: number; n: number }>(`SELECT doctor_id, COUNT(*) AS n FROM appointments WHERE status = 'booked' AND substr(start_at,1,10) = ? GROUP BY doctor_id`, [tomorrow]);
    for (const d of docs) await notifyUser(d.doctor_id, 'daily_list', `Your appointments for ${fmtDate(tomorrow)}`, `You have ${d.n} appointment(s) tomorrow. See your dashboard for times and venues.`, { link: '/doctor' });
    setSetting('last_daily_list', today);
    out.doctorDailyLists = docs.length;
  }

  // 4. Patients who have not booked
  const days = getNum('booking_reminder_days') || 5;
  const max = getNum('booking_reminder_max') || 3;
  const unbooked = all<CaseRow>(`SELECT * FROM cases WHERE status IN ('awaiting_booking','dna')`);
  let bookingReminders = 0;
  for (const c of unbooked) {
    const since = (c.last_booking_reminder_at || c.accepted_at || c.submitted_at || '').slice(0, 10);
    if (!since || addDays(since, days) > today) continue;
    if (c.booking_reminders_sent < max) {
      await sendPatientLink(c.id, 'reminder');
      run('UPDATE cases SET booking_reminders_sent = booking_reminders_sent + 1, last_booking_reminder_at = ? WHERE id = ?', [today, c.id]);
      addEvent(c.id, 'reminder', `Booking reminder ${c.booking_reminders_sent + 1} sent to the claimant.`, { actor: 'System', internal: true });
      bookingReminders++;
      if (c.booking_reminders_sent + 1 === max) {
        await notifyFirm(c.id, 'not_booked', 'Your client has not booked', `Your client has not booked an appointment after ${max} reminders. Please contact them and ask them to use the link we sent, or call Medicolex.`, `/solicitor/cases/${c.id}`);
        addEvent(c.id, 'reminder', `Solicitor told that the claimant has not booked after ${max} reminders.`, { actor: 'System' });
      }
    }
  }
  out.bookingReminders = bookingReminders;

  // 5. Turnaround risk alerts (once per case per target)
  const live = all<CaseRow & { reference: string }>(`SELECT * FROM cases WHERE status NOT IN ('invoiced','post_report','closed','cancelled','on_hold')`);
  let risk = 0;
  for (const c of live) {
    const r = turnaroundRisk(c);
    if (r === 'ok') continue;
    const tag = `risk:${r}:${c.status}`;
    if (get(`SELECT 1 FROM case_events WHERE case_id = ? AND type = 'risk' AND message LIKE ?`, [c.id, `%${tag}%`])) continue;
    addEvent(c.id, 'risk', `Turnaround target ${r === 'breached' ? 'breached' : 'at risk'} (${tag}).`, { actor: 'System', internal: true });
    await notifyStaff('turnaround_risk', `Turnaround ${r === 'breached' ? 'breached' : 'at risk'}: ${c.reference}`, `Case ${c.reference} is ${r === 'breached' ? 'past' : 'close to'} its turnaround target.`, { link: `/admin/cases/${c.id}`, caseId: c.id });
    if (c.doctor_id && !['awaiting_allocation', 'offered'].includes(c.status)) await notifyUser(c.doctor_id, 'turnaround_risk', `Turnaround ${r === 'breached' ? 'breached' : 'at risk'}: ${c.reference}`, `Case ${c.reference} is ${r === 'breached' ? 'past' : 'close to'} its turnaround target.`, { link: `/doctor/cases/${c.id}`, caseId: c.id });
    risk++;
  }
  out.turnaroundAlerts = risk;

  // 6. Doctor document / indemnity expiry alerts (30 days)
  const alertDays = getNum('expiry_alert_days') || 30;
  const horizon = addDays(today, alertDays);
  const expiring = all<{ doctor_id: number; label: string; expiry: string; key: string }>(`
    SELECT user_id AS doctor_id, 'Indemnity insurance' AS label, indemnity_expiry AS expiry, 'ind-' || user_id || '-' || indemnity_expiry AS key FROM doctors WHERE indemnity_expiry IS NOT NULL AND indemnity_expiry <= ?
    UNION ALL
    SELECT doctor_id, COALESCE(label, doc_type), expiry_date, 'doc-' || id || '-' || expiry_date FROM doctor_documents WHERE expiry_date IS NOT NULL AND expiry_date <= ?`, [horizon, horizon]);
  let exp = 0;
  for (const e of expiring) {
    if (get(`SELECT 1 FROM notifications WHERE template = 'expiry_alert' AND link LIKE ?`, [`%#${e.key}`])) continue;
    const msg = `${e.label} ${e.expiry < today ? 'expired' : 'expires'} on ${fmtDate(e.expiry)}. Please upload a renewed document. Doctors with expired documents cannot be allocated new cases.`;
    await notifyUser(e.doctor_id, 'expiry_alert', `${e.label} ${e.expiry < today ? 'has expired' : 'expiring soon'}`, msg, { link: `/doctor/profile#${e.key}` });
    await notifyStaff('expiry_alert', `Doctor document ${e.expiry < today ? 'expired' : 'expiring'}`, msg, { link: `/admin/doctors/${e.doctor_id}#${e.key}` });
    exp++;
  }
  out.expiryAlerts = exp;

  // 7. Finance: chasers, monthly invoicing and doctor statements (1st of month)
  out.chasers = await runChasers();
  const monthKey = today.slice(0, 7);
  if (opts.forceMonthly || (today.slice(8, 10) === '01' && getSetting('last_monthly_run') !== monthKey)) {
    out.monthlyInvoices = await runMonthlyInvoicing();
    const prevMonthEnd = addDays(today.slice(0, 7) + '-01', -1);
    out.statements = await generateStatements(prevMonthEnd.slice(0, 7) + '-01', opts.forceMonthly ? today : prevMonthEnd);
    setSetting('last_monthly_run', monthKey);
  }

  // 8. Retention: delete audio recordings a set period after the final report is released
  const retDays = getNum('retention_recording_days');
  if (retDays > 0) {
    const cutoff = addDays(today, -retDays);
    const old = all<{ id: number; file_id: string; case_id: number }>(`SELECT r.id, r.file_id, r.case_id FROM recordings r JOIN cases c ON c.id = r.case_id
      WHERE c.released_at IS NOT NULL AND substr(c.released_at,1,10) <= ? AND r.status != 'deleted'`, [cutoff]);
    for (const r of old) {
      deleteFileData(r.file_id);
      run(`UPDATE recordings SET status = 'deleted' WHERE id = ?`, [r.id]);
      addEvent(r.case_id, 'retention', 'Audio recording deleted under the retention policy (transcript kept).', { actor: 'System', internal: true });
    }
    out.recordingsDeleted = old.length;
  }
  setSetting('last_jobs_run', nowUtc());
  return out;
}

export function ensureNotOnHold(caseId: number) {
  const c = get<{ status: string }>('SELECT status FROM cases WHERE id = ?', [caseId]);
  if (c?.status === 'on_hold') throw new Error('This case is on hold.');
  if (c?.status === 'cancelled') throw new Error('This case has been cancelled.');
}
export { setStatus };
