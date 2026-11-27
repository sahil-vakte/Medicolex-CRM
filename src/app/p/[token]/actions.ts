'use server';
import { redirect } from 'next/navigation';
import { get, insert, run } from '@/lib/db';
import { findLink, linkProblem, patientVerified, startPatientSession } from '@/lib/patient';
import { getCase, addEvent } from '@/lib/cases';
import { bookSlot, cancelAppointment } from '@/lib/booking';
import { getNum, getSetting } from '@/lib/settings';
import { saveFile } from '@/lib/storage';
import { buildPdf, pngFromDataUrl } from '@/lib/pdf';
import { audit } from '@/lib/audit';
import { notifyStaff } from '@/lib/notify';
import { clientIp } from '@/lib/auth';
import { headers } from 'next/headers';
import { str, nowLocal, fmtDateTime, hoursUntil } from '@/lib/util';
import { unstable_rethrow } from 'next/navigation';
import { activeAppointment } from '@/lib/booking';

async function load(fd: FormData) {
  const token = str(fd, 'token');
  const l = findLink(token);
  if (linkProblem(l) || !(await patientVerified(l!))) redirect(`/p/${token}`);
  return { token, link: l!, c: getCase(l!.case_id)! };
}
const go = (token: string, step: string, msg?: string, err?: string): never =>
  redirect(`/p/${token}?step=${step}${msg ? '&ok=' + encodeURIComponent(msg) : ''}${err ? '&err=' + encodeURIComponent(err) : ''}`);

export async function verifyDobAction(fd: FormData) {
  const token = str(fd, 'token');
  const l = findLink(token);
  if (linkProblem(l)) redirect(`/p/${token}`);
  const c = getCase(l!.case_id)!;
  const ip = await clientIp();
  if (str(fd, 'dob') !== c.dob) {
    const attempts = l!.dob_attempts + 1;
    run('UPDATE magic_links SET dob_attempts = ?, locked = ? WHERE id = ?', [attempts, attempts >= 5 ? 1 : 0, l!.id]);
    audit({ actor: 'patient', action: 'magic_link.dob_failed', entity: 'case', entityId: c.id, ip, details: { attempts } });
    if (attempts >= 5) await notifyStaff('link_locked', 'Patient link locked', `A patient link for ${c.reference} was locked after 5 incorrect date-of-birth attempts.`, { link: `/admin/cases/${c.id}` });
    redirect(`/p/${token}?err=` + encodeURIComponent(attempts >= 5 ? 'Too many attempts. Please call Medicolex.' : `That date of birth does not match. ${5 - attempts} attempt(s) left.`));
  }
  await startPatientSession(l!);
  audit({ actor: 'patient', action: 'magic_link.opened', entity: 'case', entityId: c.id, ip });
  redirect(`/p/${token}`);
}

export async function detailsAction(fd: FormData) {
  const { token, c } = await load(fd);
  run('UPDATE claimants SET phone = ?, email = ?, address = ?, postcode = ? WHERE id = ?', [str(fd, 'phone'), str(fd, 'email'), str(fd, 'address'), str(fd, 'postcode'), c.claimant_id]);
  run('UPDATE cases SET accessibility_needs = ?, interpreter_needed = ?, interpreter_language = ? WHERE id = ?', [str(fd, 'accessibility') || null, fd.get('interpreter') ? 1 : 0, str(fd, 'language') || null, c.id]);
  addEvent(c.id, 'patient_details', 'Claimant confirmed their contact details.', { actor: 'Claimant', internal: true });
  if (fd.get('interpreter')) addEvent(c.id, 'interpreter', `Claimant needs an interpreter (${str(fd, 'language') || 'language not given'}).`, { actor: 'Claimant' });
  go(token, 'consent', 'Details saved.');
}

export async function consentAction(fd: FormData) {
  const { token, c } = await load(fd);
  const png = pngFromDataUrl(str(fd, 'signature'));
  if (!png) go(token, 'consent', undefined, 'Please sign in the box before continuing.');
  const wording = getSetting('consent_wording');
  const lines = wording.split('\n').filter(Boolean);
  for (let i = 0; i < lines.length; i++) if (!fd.get(`c${i}`)) go(token, 'consent', undefined, 'Please tick every statement to give consent.');
  const ip = await clientIp();
  const ua = (await headers()).get('user-agent') || '';
  const signedAt = nowLocal();
  try {
    const sig = saveFile(png!, `consent-signature-${c.reference}.png`, 'image/png', null);
    const pdf = await buildPdf({ title: 'Consent to examination, recording and report', subtitle: `${c.first_name} ${c.last_name} · ${c.reference}`, footerRef: c.reference, company: getSetting('company_name'),
      legalLine: `${getSetting('company_name')} is a trading name of ${getSetting('legal_name')}. Consent wording version ${getSetting('consent_version')}.` }, [
      { type: 'kv', rows: [['Claimant', `${c.first_name} ${c.last_name}`], ['Date of birth', c.dob], ['Instructing solicitor', c.firm_name], ['Specialty', c.specialty_name]] },
      { type: 'heading', text: 'Statements agreed' },
      ...lines.map((l) => ({ type: 'para' as const, text: '[x] ' + l })),
      { type: 'heading', text: 'Signature' },
      { type: 'image', png: png!, width: 180 },
      { type: 'para', text: `Signed name: ${str(fd, 'signed_name')}\nDate and time: ${fmtDateTime(signedAt)}\nIP address: ${ip}\nDevice: ${ua.slice(0, 120)}` },
    ]);
    const pf = saveFile(pdf, `${c.reference}-consent.pdf`, 'application/pdf', null);
    insert('INSERT INTO consents (case_id, wording_version, wording_text, items_json, signed_name, signature_file_id, pdf_file_id, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)',
      [c.id, getSetting('consent_version'), wording, JSON.stringify(lines.map((_, i) => !!fd.get(`c${i}`))), str(fd, 'signed_name'), sig.id, pf.id, ip, ua]);
    insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, page_count, solicitor_visible) VALUES (?,?,?,?,?,0)', [c.id, pf.id, 'consent', 'Signed consent form', 1]);
  } catch (e) { unstable_rethrow(e); go(token, 'consent', undefined, 'Sorry, something went wrong saving your consent. Please try again.'); }
  addEvent(c.id, 'consent', 'Claimant signed the consent form.', { actor: 'Claimant' });
  audit({ actor: 'patient', action: 'consent.signed', entity: 'case', entityId: c.id, ip });
  go(token, 'questionnaire', 'Thank you for giving your consent.');
}

export async function questionnaireAction(fd: FormData) {
  const { token, c } = await load(fd);
  const answers: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k !== 'token' && !k.startsWith('$') && typeof v === 'string') answers[k] = v.trim();
  run('INSERT INTO questionnaires (case_id, answers_json) VALUES (?,?) ON CONFLICT(case_id) DO UPDATE SET answers_json = excluded.answers_json, submitted_at = datetime(\'now\')', [c.id, JSON.stringify(answers)]);
  if (answers.occupation) run('UPDATE claimants SET occupation = ? WHERE id = ?', [answers.occupation, c.claimant_id]);
  addEvent(c.id, 'questionnaire', 'Claimant completed the pre-consultation questionnaire.', { actor: 'Claimant', internal: true });
  go(token, 'booking', 'Thank you. Your answers have been saved.');
}

export async function bookAction(fd: FormData) {
  const { token, c } = await load(fd);
  if (!get('SELECT 1 FROM consents WHERE case_id = ?', [c.id])) go(token, 'consent', undefined, 'Please sign the consent form first.');
  if (!['awaiting_booking', 'booked', 'dna'].includes(c.status)) go(token, 'booking', undefined, 'This appointment cannot be changed online. Please call Medicolex.');
  const cur = activeAppointment(c.id);
  if (cur && cur.status === 'booked' && hoursUntil(cur.start_at) <= (getNum('patient_change_cutoff_hours') || 48)) go(token, 'booking', undefined, 'Your appointment is too close to change online. Please call Medicolex.');
  try { await bookSlot(c.id, Number(fd.get('slot_id')), 'patient', { label: 'Claimant' }); }
  catch (e: any) { unstable_rethrow(e); go(token, 'booking', undefined, e.message); }
  go(token, 'summary', 'Your appointment is booked. We have sent a confirmation by email and text.');
}

export async function cancelAction(fd: FormData) {
  const { token, c } = await load(fd);
  const cur = activeAppointment(c.id);
  if (!cur || hoursUntil(cur.start_at) <= (getNum('patient_change_cutoff_hours') || 48)) go(token, 'booking', undefined, 'This appointment cannot be cancelled online. Please call Medicolex.');
  await cancelAppointment(c.id, { label: 'Claimant' }, 'cancelled by the claimant online');
  await notifyStaff('patient_cancelled', 'Claimant cancelled appointment', `The claimant for ${c.reference} cancelled their appointment online.`, { link: `/admin/cases/${c.id}`, caseId: c.id });
  go(token, 'booking', 'Your appointment has been cancelled. Please choose a new time.');
}
