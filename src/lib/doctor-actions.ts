'use server';
import { requireDoctor, clientIp } from './auth';
import { all, get, insert, run } from './db';
import { addEvent, getCase, setStatus, specConfig, specialty, REQUEST_TYPES } from './cases';
import { markAttendance, createSession as createAvailability } from './booking';
import { generateDraft } from './ai';
import { ensureReport, getReport, saveVersion, submitForQa, signReport, sectionsFor, currentVersion } from './reports';
import { transcribeRecording } from './transcribe';
import { saveUpload, saveFile } from './storage';
import { pngFromDataUrl } from './pdf';
import { notifyStaff } from './notify';
import { audit } from './audit';
import { guard } from './flash';
import { int, str, utcPlus, parseJson, nowUtc, todayLocal } from './util';

async function myCase(caseId: number) {
  const u = await requireDoctor();
  const c = getCase(caseId);
  if (!c || c.doctor_id !== u.id) throw new Error('This case is not allocated to you.');
  return { u, c };
}

export async function respondOfferAction(fd: FormData) {
  const u = await requireDoctor();
  const offerId = int(fd, 'offer_id');
  const accept = str(fd, 'decision') === 'accept';
  await guard(accept ? '/doctor/offers' : '/doctor/offers', async () => {
    const o = get<{ id: number; case_id: number; doctor_id: number; status: string; expires_at: string }>('SELECT * FROM offers WHERE id = ?', [offerId]);
    if (!o || o.doctor_id !== u.id || o.status !== 'pending') throw new Error('This offer is no longer available.');
    if (o.expires_at < nowUtc()) throw new Error('This offer has expired.');
    const c = getCase(o.case_id)!;
    if (accept) {
      const conflict = { no_treating: !!fd.get('no_treating'), no_link_parties: !!fd.get('no_link_parties'), no_other: !!fd.get('no_other'), notes: str(fd, 'conflict_notes') };
      if (!conflict.no_treating || !conflict.no_link_parties || !conflict.no_other) throw new Error('You must confirm every conflict-of-interest statement to accept. If you have a conflict, decline the offer and explain why.');
      const { sendPatientLink } = await import('./booking');
      run(`UPDATE offers SET status = 'accepted', conflict_json = ?, responded_at = ? WHERE id = ?`, [JSON.stringify(conflict), nowUtc(), o.id]);
      run(`UPDATE cases SET status = 'awaiting_booking', accepted_at = ?, booking_reminders_sent = 0, last_booking_reminder_at = NULL WHERE id = ?`, [todayLocal() + 'T' + new Date().toISOString().slice(11, 16), o.case_id]);
      addEvent(o.case_id, 'accepted', `Expert appointed: ${u.name}. Conflict-of-interest declaration completed.`, { userId: u.id, actor: u.name });
      audit({ userId: u.id, actor: u.email, action: 'offer.accepted', entity: 'case', entityId: o.case_id, details: conflict });
      await sendPatientLink(o.case_id, 'initial');
      const { notifyFirm } = await import('./notify');
      await notifyFirm(o.case_id, 'case_accepted', `Expert appointed – ${c.reference}`, `${u.name} (${c.specialty_name}) has been appointed. We have sent your client a secure link to book their appointment.`, `/solicitor/cases/${o.case_id}`);
      await notifyStaff('offer_accepted', 'Offer accepted', `${u.name} accepted ${c.reference}.`, { link: `/admin/cases/${o.case_id}`, caseId: o.case_id, emailOff: true });
      return `Case accepted. The claimant has been sent a booking link.`;
    }
    const reason = str(fd, 'reason');
    if (!reason) throw new Error('Please give a reason for declining.');
    run(`UPDATE offers SET status = 'declined', reason = ?, responded_at = ? WHERE id = ?`, [reason, nowUtc(), o.id]);
    run(`UPDATE cases SET status = 'awaiting_allocation', doctor_id = NULL WHERE id = ?`, [o.case_id]);
    addEvent(o.case_id, 'offer', `${u.name} declined the offer: ${reason}. Returned to the allocation queue.`, { userId: u.id, actor: u.name, internal: true });
    audit({ userId: u.id, actor: u.email, action: 'offer.declined', entity: 'case', entityId: o.case_id, details: { reason } });
    await notifyStaff('offer_declined', 'Offer declined', `${u.name} declined ${c.reference}: ${reason}`, { link: '/admin/allocation', caseId: o.case_id });
    return 'Offer declined.';
  });
}

export async function attendanceAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  await guard(`/doctor/cases/${caseId}?tab=consultation`, async () => {
    const { u } = await myCase(caseId);
    const outcome = str(fd, 'outcome') === 'dna' ? 'dna' : 'attended';
    await markAttendance(caseId, outcome, { userId: u.id, label: u.name });
    return outcome === 'dna' ? 'Recorded as did not attend. The claimant and solicitor have been told.' : 'Marked as attended.';
  });
}

export async function saveExamAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  await guard(`/doctor/cases/${caseId}?tab=consultation`, async () => {
    const { u, c } = await myCase(caseId);
    const schema = specConfig(specialty(c.specialty_id)).exam;
    const data: Record<string, string> = {};
    for (const g of schema.groups) for (const f of g.fields) {
      if (f.type.startsWith('bilateral')) { data[`${f.key}_r`] = str(fd, `${f.key}_r`); data[`${f.key}_l`] = str(fd, `${f.key}_l`); }
      else data[f.key] = str(fd, f.key);
    }
    const prev = get<{ id: number; version: number }>('SELECT id, version FROM exam_records WHERE case_id = ? ORDER BY id DESC LIMIT 1', [caseId]);
    const appt = get<{ id: number }>(`SELECT id FROM appointments WHERE case_id = ? AND status IN ('booked','attended') ORDER BY id DESC LIMIT 1`, [caseId]);
    insert('INSERT INTO exam_records (case_id, appointment_id, data_json, remarks, version, author_id) VALUES (?,?,?,?,?,?)', [caseId, appt?.id ?? null, JSON.stringify(data), str(fd, 'remarks'), (prev?.version || 0) + 1, u.id]);
    audit({ userId: u.id, actor: u.email, action: 'exam.saved', entity: 'case', entityId: caseId });
    const missing = schema.groups.flatMap((g) => g.fields).filter((f) => f.required && (f.type.startsWith('bilateral') ? !data[`${f.key}_r`] || !data[`${f.key}_l`] : !data[f.key]));
    return missing.length ? `Saved. Still to record: ${missing.map((m) => m.label).join(', ')}.` : 'Examination findings saved.';
  });
}

export async function uploadPhotoAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  await guard(`/doctor/cases/${caseId}?tab=consultation`, async () => {
    const { u } = await myCase(caseId);
    if (!get('SELECT 1 FROM consents WHERE case_id = ?', [caseId])) throw new Error('Photos need the claimant\'s consent first.');
    const files = fd.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
    for (const f of files) {
      if (!f.type.startsWith('image/')) throw new Error('Photos must be images.');
      const row = await saveUpload(f, u.id);
      insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, page_count, uploaded_by, solicitor_visible) VALUES (?,?,?,?,?,?,0)', [caseId, row.id, 'exam_photo', str(fd, 'caption') || 'Examination photo', 1, u.id]);
    }
    addEvent(caseId, 'photos', `${files.length} examination photo(s) added.`, { userId: u.id, actor: u.name, internal: true });
    return `${files.length} photo(s) saved.`;
  });
}

export async function saveTranscriptAction(fd: FormData) {
  const recId = int(fd, 'recording_id');
  const rec = get<{ case_id: number }>('SELECT case_id FROM recordings WHERE id = ?', [recId]);
  await guard(`/doctor/cases/${rec?.case_id}?tab=recordings`, async () => {
    if (!rec) throw new Error('Recording not found.');
    const { u } = await myCase(rec.case_id);
    const last = get<{ version: number }>('SELECT MAX(version) AS version FROM transcripts WHERE recording_id = ?', [recId]);
    const segs = parseJson<any[]>(str(fd, 'segments'), []);
    insert('INSERT INTO transcripts (recording_id, version, segments_json, speakers_json, is_machine, edited_by) VALUES (?,?,?,?,0,?)', [recId, (last?.version || 0) + 1, JSON.stringify(segs), str(fd, 'speakers'), u.id]);
    audit({ userId: u.id, actor: u.email, action: 'transcript.edited', entity: 'recording', entityId: recId });
    return 'Transcript saved as a new version. The original machine version is kept.';
  });
}

export async function retranscribeAction(fd: FormData) {
  const recId = int(fd, 'recording_id');
  const rec = get<{ case_id: number }>('SELECT case_id FROM recordings WHERE id = ?', [recId]);
  await guard(`/doctor/cases/${rec?.case_id}?tab=recordings`, async () => {
    if (!rec) throw new Error('Recording not found.');
    await myCase(rec.case_id);
    await transcribeRecording(recId);
    return 'Transcription re-run.';
  });
}

export async function regenerateSectionAction(section: string, fd: FormData) {
  return draftImpl(fd, section);
}
export async function generateDraftAction(fd: FormData) {
  return draftImpl(fd, '');
}
async function draftImpl(fd: FormData, section: string) {
  const caseId = int(fd, 'case_id');
  const reportIdIn = int(fd, 'report_id');
  await guard(`/doctor/cases/${caseId}?tab=report${reportIdIn ? '&r=' + reportIdIn : ''}`, async () => {
    const { u, c } = await myCase(caseId);
    const r = reportIdIn ? getReport(reportIdIn)! : ensureReport(caseId);
    if (r.case_id !== caseId) throw new Error('Not permitted.');
    if (!['drafting', 'returned'].includes(r.status)) throw new Error('This report is locked.');
    if (r.kind !== 'main' && r.kind !== 'amendment' && r.kind !== 'reexam') throw new Error('AI drafting is available for full reports. Write your answers directly.');
    const d = await generateDraft(caseId, section || undefined);
    if (section) {
      // keep the doctor's other edits from the form, replace only the chosen section
      const prev = parseJson<Record<string, string>>(currentVersion(r)?.sections_json, {});
      const fromForm: Record<string, string> = {};
      for (const [k, v] of fd.entries()) if (k.startsWith('s_') && typeof v === 'string') fromForm[k.slice(2)] = v;
      const merged = { ...prev, ...fromForm, [section]: d.sections[section] };
      const prevFlags = parseJson<Record<string, boolean>>(currentVersion(r)?.ai_flags_json, {});
      saveVersion(r.id, merged, { aiFlags: { ...prevFlags, [section]: true }, sources: d.sources, userId: u.id, note: `AI regenerated: ${section}` });
    } else {
      saveVersion(r.id, d.sections, { aiFlags: d.aiFlags, sources: d.sources, userId: u.id, note: `AI first draft (${d.provider})` });
    }
    if (['attended'].includes(c.status)) setStatus(caseId, 'drafting');
    addEvent(caseId, 'draft', section ? `AI regenerated the "${section}" section.` : `AI first draft generated (${d.provider}).`, { userId: u.id, actor: u.name, internal: true });
    audit({ userId: u.id, actor: u.email, action: 'report.ai_draft', entity: 'report', entityId: r.id, details: { section: section || 'all', provider: d.provider } });
    return section ? 'Section regenerated. Review it carefully.' : 'First draft generated. Review every section before submitting for QA.';
  });
}

function collectSections(fd: FormData) {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith('s_') && typeof v === 'string') out[k.slice(2)] = v.replace(/\r\n/g, '\n');
  return out;
}

export async function saveReportAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  const reportId = int(fd, 'report_id');
  await guard(`/doctor/cases/${caseId}?tab=report&r=${reportId}`, async () => {
    const { u } = await myCase(caseId);
    const r = getReport(reportId);
    if (!r || r.case_id !== caseId) throw new Error('Report not found.');
    if (fd.get('new_version')) {
      const prev = parseJson<Record<string, string>>(currentVersion(r)?.sections_json, {});
      saveVersion(reportId, prev, { userId: u.id, note: 'New version started after signature' });
      audit({ userId: u.id, actor: u.email, action: 'report.new_version', entity: 'report', entityId: reportId });
      return 'A new editable version has been created. It must go through QA and be signed again.';
    }
    if (!['drafting', 'returned'].includes(r.status)) throw new Error('This report is locked.');
    const v = saveVersion(reportId, collectSections(fd), { userId: u.id, note: str(fd, 'note') || 'Doctor edits' });
    audit({ userId: u.id, actor: u.email, action: 'report.saved', entity: 'report', entityId: reportId, details: { version: v } });
    return `Saved as version ${v}.`;
  });
}

export async function submitReportAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  const reportId = int(fd, 'report_id');
  await guard(`/doctor/cases/${caseId}?tab=report&r=${reportId}`, async () => {
    const { u } = await myCase(caseId);
    const r = getReport(reportId)!;
    if (!['drafting', 'returned'].includes(r.status)) throw new Error('This report is locked.');
    const sections = collectSections(fd);
    if (Object.keys(sections).length) saveVersion(reportId, sections, { userId: u.id, note: str(fd, 'note') || 'Submitted for QA' });
    await submitForQa(reportId, u.id, u.name);
    if (r.request_id) run(`UPDATE post_requests SET status = 'answered' WHERE id = ?`, [r.request_id]);
    return 'Submitted to Medicolex for QA review.';
  });
}

export async function signReportAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  const reportId = int(fd, 'report_id');
  await guard(`/doctor/cases/${caseId}?tab=report&r=${reportId}`, async () => {
    const { u } = await myCase(caseId);
    const drawn = pngFromDataUrl(str(fd, 'signature'));
    const png = fd.get('use_stored') && !drawn ? null : drawn;
    if (!fd.get('use_stored') && !drawn) throw new Error('Please draw your signature or use your stored signature.');
    await signReport(reportId, u.id, png, await clientIp(), u.name);
    return 'Report signed. Medicolex will release it to the solicitor.';
  });
}

export async function startResponseAction(fd: FormData) {
  const caseId = int(fd, 'case_id');
  const reqId = int(fd, 'request_id');
  await guard(`/doctor/cases/${caseId}?tab=report`, async () => {
    const { u, c } = await myCase(caseId);
    const req = get<{ id: number; type: string; status: string }>('SELECT * FROM post_requests WHERE id = ? AND case_id = ?', [reqId, caseId]);
    if (!req || req.status !== 'with_doctor') throw new Error('This request is not waiting for you.');
    const kind = req.type === 'part35' ? 'part35_answers' : req.type === 'addendum' ? 'addendum' : req.type === 'amendment' ? 'amendment' : 'reexam';
    const r = ensureReport(caseId, kind, req.id);
    if (!r.current_version) {
      const main = get<{ id: number; current_version: number }>(`SELECT * FROM reports WHERE case_id = ? AND kind = 'main'`, [caseId]);
      const mainSections = main ? parseJson<Record<string, string>>(get<{ sections_json: string }>('SELECT sections_json FROM report_versions WHERE report_id = ? AND version = ?', [main.id, main.current_version])?.sections_json, {}) : {};
      const start = ['amendment', 'reexam'].includes(kind) ? mainSections : { response: '' };
      saveVersion(r.id, start, { userId: u.id, note: `Started ${REQUEST_TYPES[req.type]}` });
    }
    void sectionsFor; void c;
    return 'Response started.';
  }, `/doctor/cases/${caseId}?tab=report`);
}

// ---------- Availability ----------
export async function addAvailabilityAction(fd: FormData) {
  const u = await requireDoctor();
  await guard('/doctor/availability', () => {
    const venue = int(fd, 'venue_id');
    if (!get('SELECT 1 FROM doctor_venues WHERE doctor_id = ? AND venue_id = ?', [u.id, venue])) throw new Error('Choose one of your venues.');
    const date = str(fd, 'date'), start = str(fd, 'start'), end = str(fd, 'end');
    if (!date || date < todayLocal()) throw new Error('Choose a future date.');
    if (end <= start) throw new Error('End time must be after start time.');
    const repeat = Math.min(12, Math.max(1, int(fd, 'repeat') || 1));
    const specId = get<{ specialty_id: number }>('SELECT specialty_id FROM doctor_specialties WHERE doctor_id = ? LIMIT 1', [u.id])?.specialty_id ?? null;
    let slots = 0;
    for (let i = 0; i < repeat; i++) {
      const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7 * i);
      const day = d.toISOString().slice(0, 10);
      const clash = get(`SELECT 1 FROM availability_sessions WHERE doctor_id = ? AND date = ? AND NOT (end_time <= ? OR start_time >= ?)`, [u.id, day, start, end]);
      if (clash) continue;
      slots += createAvailability(u.id, venue, day, start, end, specId, u.id).slots;
    }
    audit({ userId: u.id, actor: u.email, action: 'availability.added', details: { date, start, end, repeat } });
    return `${slots} appointment slot(s) published.`;
  });
}
export async function removeSessionAction(fd: FormData) {
  const u = await requireDoctor();
  await guard('/doctor/availability', () => {
    const sid = int(fd, 'session_id');
    const s = get<{ doctor_id: number }>('SELECT doctor_id FROM availability_sessions WHERE id = ?', [sid]);
    if (!s || s.doctor_id !== u.id) throw new Error('Not permitted.');
    if (get(`SELECT 1 FROM slots WHERE session_id = ? AND status = 'booked'`, [sid])) throw new Error('This session has bookings. Ask Medicolex to move them first, or block the free slots instead.');
    run('DELETE FROM slots WHERE session_id = ?', [sid]); run('DELETE FROM availability_sessions WHERE id = ?', [sid]);
    return 'Session removed.';
  });
}
export async function toggleSlotAction(fd: FormData) {
  const u = await requireDoctor();
  await guard('/doctor/availability', () => {
    const s = get<{ doctor_id: number; status: string }>('SELECT doctor_id, status FROM slots WHERE id = ?', [int(fd, 'slot_id')]);
    if (!s || s.doctor_id !== u.id || s.status === 'booked') throw new Error('Not permitted.');
    run('UPDATE slots SET status = ? WHERE id = ?', [s.status === 'open' ? 'blocked' : 'open', int(fd, 'slot_id')]);
    return s.status === 'open' ? 'Slot blocked.' : 'Slot reopened.';
  });
}

// ---------- Profile ----------
export async function updateProfileAction(fd: FormData) {
  const u = await requireDoctor();
  await guard('/doctor/profile', () => {
    run('UPDATE users SET phone = ? WHERE id = ?', [str(fd, 'phone'), u.id]);
    run('UPDATE doctors SET qualifications = ?, ml_training = ?, bio = ?, bank_name = ?, bank_sort_code = ?, bank_account = ? WHERE user_id = ?',
      [str(fd, 'qualifications'), str(fd, 'ml_training'), str(fd, 'bio'), str(fd, 'bank_name'), str(fd, 'bank_sort_code'), str(fd, 'bank_account'), u.id]);
    audit({ userId: u.id, actor: u.email, action: 'doctor.profile_updated', entity: 'user', entityId: u.id });
    return 'Profile saved.';
  });
}
export async function saveSignatureAction(fd: FormData) {
  const u = await requireDoctor();
  await guard('/doctor/profile', () => {
    const png = pngFromDataUrl(str(fd, 'signature'));
    if (!png) throw new Error('Draw your signature first.');
    const f = saveFile(png, `signature-${u.id}.png`, 'image/png', u.id);
    run('UPDATE doctors SET signature_file_id = ? WHERE user_id = ?', [f.id, u.id]);
    audit({ userId: u.id, actor: u.email, action: 'doctor.signature_updated', entity: 'user', entityId: u.id });
    return 'Signature saved.';
  });
}
export async function uploadDoctorDocAction(fd: FormData) {
  const u = await requireDoctor();
  await guard('/doctor/profile', async () => {
    const f = fd.get('file');
    if (!(f instanceof File) || !f.size) throw new Error('Choose a file.');
    const row = await saveUpload(f, u.id);
    const type = str(fd, 'doc_type') || 'other';
    const expiry = str(fd, 'expiry') || null;
    insert('INSERT INTO doctor_documents (doctor_id, doc_type, label, file_id, expiry_date) VALUES (?,?,?,?,?)', [u.id, type, str(fd, 'label') || type, row.id, expiry]);
    if (type === 'indemnity' && expiry) run('UPDATE doctors SET indemnity_expiry = ?, indemnity_provider = COALESCE(NULLIF(?, \'\'), indemnity_provider) WHERE user_id = ?', [expiry, str(fd, 'label'), u.id]);
    if (type === 'cv') run('UPDATE doctors SET cv_file_id = ? WHERE user_id = ?', [row.id, u.id]);
    await notifyStaff('doctor_document', 'Doctor uploaded a document', `${u.name} uploaded ${str(fd, 'label') || type}.`, { link: `/admin/doctors/${u.id}`, emailOff: true });
    return 'Document uploaded.';
  });
}
void all; void utcPlus;
