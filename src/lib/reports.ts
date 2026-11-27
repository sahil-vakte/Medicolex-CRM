import { all, get, insert, run, tx } from './db';
import { addEvent, getCase, setStatus, specialty, specConfig, priceFor, doctorRate, REQUEST_TYPES } from './cases';
import { activeAppointment } from './booking';
import { examLines, type Source } from './ai';
import { buildPdf, type Block } from './pdf';
import { saveFile, readFile } from './storage';
import { getSetting } from './settings';
import { fmtDate, fmtDateTime, parseJson, sha256, todayLocal, nowLocal, age } from './util';
import { notifyFirm, notifyStaff, notifyUser } from './notify';
import { addCharge, addDoctorFee, invoiceCaseCharges } from './finance';
import { audit } from './audit';

export type Report = { id: number; case_id: number; kind: string; request_id: number | null; status: string; current_version: number; released_version: number | null; released_at: string | null; created_at: string };
export type ReportVersion = { id: number; report_id: number; version: number; sections_json: string; ai_flags_json: string; sources_json: string; note: string | null; created_by: number | null; created_at: string; author?: string };

export const REPORT_KIND_LABEL: Record<string, string> = { main: 'Medico-legal report', addendum: 'Addendum report', part35_answers: 'Answers to Part 35 questions', amendment: 'Amended report', reexam: 'Re-examination report' };
export const REPORT_STATUS_LABEL: Record<string, string> = { drafting: 'Drafting', in_qa: 'In QA review', returned: 'Returned by QA', awaiting_signature: 'Awaiting signature', signed: 'Signed', released: 'Released' };

import type { TemplateSection } from './specialty-config';
/** Sections used by a report: full template for main/amendment/re-examination; a single response section plus the locked declarations for Part 35 answers and addenda */
export function sectionsFor(kind: string, tpl: { sections: TemplateSection[] }): TemplateSection[] {
  if (['part35_answers', 'addendum'].includes(kind)) return [{ key: 'response', title: kind === 'part35_answers' ? 'Answers to written questions' : 'Addendum', guidance: 'Answer each question in turn, or set out the additional opinion.' }, ...tpl.sections.filter((s) => s.locked)];
  return tpl.sections;
}

export function reportsForCase(caseId: number) { return all<Report>('SELECT * FROM reports WHERE case_id = ? ORDER BY id', [caseId]); }
export function getReport(id: number) { return get<Report>('SELECT * FROM reports WHERE id = ?', [id]); }
export function versions(reportId: number) {
  return all<ReportVersion>('SELECT rv.*, u.name AS author FROM report_versions rv LEFT JOIN users u ON u.id = rv.created_by WHERE report_id = ? ORDER BY version DESC', [reportId]);
}
export function version(reportId: number, v: number) { return get<ReportVersion>('SELECT * FROM report_versions WHERE report_id = ? AND version = ?', [reportId, v]); }
export function currentVersion(r: Report) { return r.current_version ? version(r.id, r.current_version) : undefined; }

export function ensureReport(caseId: number, kind = 'main', requestId: number | null = null): Report {
  const existing = get<Report>('SELECT * FROM reports WHERE case_id = ? AND kind = ? AND IFNULL(request_id, 0) = ?', [caseId, kind, requestId || 0]);
  if (existing) return existing;
  const id = insert('INSERT INTO reports (case_id, kind, request_id) VALUES (?,?,?)', [caseId, kind, requestId]);
  return getReport(id)!;
}

/** Save a new version. Locked template sections are forced back to their fixed text. */
export function saveVersion(reportId: number, sections: Record<string, string>, opts: { aiFlags?: Record<string, boolean>; sources?: Source[]; userId: number | null; note?: string }) {
  const r = getReport(reportId)!;
  if (['in_qa', 'awaiting_signature'].includes(r.status) && !opts.note?.startsWith('QA')) throw new Error('This report is locked while it is with QA or awaiting signature.');
  const c = getCase(r.case_id)!;
  const tpl = { sections: sectionsFor(r.kind, specConfig(specialty(c.specialty_id)).template) };
  const prev = currentVersion(r);
  const prevSections = parseJson<Record<string, string>>(prev?.sections_json, {});
  const prevFlags = parseJson<Record<string, boolean>>(prev?.ai_flags_json, {});
  const clean: Record<string, string> = {};
  const flags: Record<string, boolean> = {};
  for (const s of tpl.sections) {
    if (s.locked) { clean[s.key] = s.fixed_text || ''; continue; }
    const v = sections[s.key] ?? prevSections[s.key] ?? '';
    clean[s.key] = v;
    if (opts.aiFlags && opts.aiFlags[s.key] !== undefined) flags[s.key] = opts.aiFlags[s.key];
    else flags[s.key] = !!prevFlags[s.key] && v === prevSections[s.key]; // edited by doctor => no longer AI text
  }
  const next = r.current_version + 1;
  const sources = opts.sources ?? parseJson<Source[]>(prev?.sources_json, []);
  tx(() => {
    insert('INSERT INTO report_versions (report_id, version, sections_json, ai_flags_json, sources_json, note, created_by) VALUES (?,?,?,?,?,?,?)',
      [reportId, next, JSON.stringify(clean), JSON.stringify(flags), JSON.stringify(sources), opts.note || null, opts.userId]);
    const newStatus = ['signed', 'released', 'returned'].includes(r.status) ? 'drafting' : r.status;
    run('UPDATE reports SET current_version = ?, status = ? WHERE id = ?', [next, newStatus, reportId]);
  });
  if (r.kind === 'main' && ['attended', 'drafting'].includes(c.status)) setStatus(c.id, 'drafting');
  return next;
}

export async function submitForQa(reportId: number, userId: number, actor: string) {
  const r = getReport(reportId)!;
  if (!r.current_version) throw new Error('Save a draft first.');
  const cur = currentVersion(r)!;
  const left = (cur.sections_json.match(/\[Doctor to confirm\]/g) || []).length;
  if (left) throw new Error(`Please resolve the ${left} "[Doctor to confirm]" placeholder(s) before submitting for QA. Your edits have been saved.`);
  const empty = Object.entries(parseJson<Record<string, string>>(cur.sections_json, {})).filter(([, v]) => !v.trim()).map(([k]) => k);
  if (empty.length) throw new Error(`Please complete every section before submitting (empty: ${empty.join(', ')}). Your edits have been saved.`);
  run(`UPDATE reports SET status = 'in_qa' WHERE id = ?`, [reportId]);
  if (r.kind === 'main') setStatus(r.case_id, 'in_qa');
  addEvent(r.case_id, 'qa', `${REPORT_KIND_LABEL[r.kind]} v${r.current_version} submitted for QA.`, { userId, actor, internal: true });
  audit({ userId, actor, action: 'report.submitted_qa', entity: 'report', entityId: reportId, details: { version: r.current_version } });
  await notifyStaff('qa_submitted', 'Report submitted for QA', 'A report is ready for QA review.', { link: `/admin/cases/${r.case_id}?tab=report`, caseId: r.case_id });
}

export async function qaDecision(reportId: number, outcome: 'approved' | 'returned', checklist: Record<string, boolean>, comments: string, userId: number, actor: string) {
  const r = getReport(reportId)!;
  if (r.status !== 'in_qa') throw new Error('Report is not in QA.');
  insert('INSERT INTO qa_reviews (report_id, version, reviewer_id, checklist_json, comments, outcome) VALUES (?,?,?,?,?,?)', [reportId, r.current_version, userId, JSON.stringify(checklist), comments, outcome]);
  const c = getCase(r.case_id)!;
  if (outcome === 'approved') {
    run(`UPDATE reports SET status = 'awaiting_signature' WHERE id = ?`, [reportId]);
    if (r.kind === 'main') setStatus(r.case_id, 'awaiting_signature');
    addEvent(r.case_id, 'qa', `QA approved v${r.current_version}. Awaiting doctor's signature.`, { userId, actor, internal: true });
    if (c.doctor_id) await notifyUser(c.doctor_id, 'ready_to_sign', 'Report ready for signature', `QA has approved your ${REPORT_KIND_LABEL[r.kind].toLowerCase()} for ${c.reference}. Please review and sign.`, { link: `/doctor/cases/${c.id}?tab=report&r=${reportId}`, caseId: c.id, sms: false });
  } else {
    run(`UPDATE reports SET status = 'returned' WHERE id = ?`, [reportId]);
    if (r.kind === 'main') setStatus(r.case_id, 'drafting');
    addEvent(r.case_id, 'qa', `QA returned v${r.current_version} to the doctor with comments.`, { userId, actor, internal: true });
    if (c.doctor_id) await notifyUser(c.doctor_id, 'qa_returned', 'Report returned by QA', `QA has returned your ${REPORT_KIND_LABEL[r.kind].toLowerCase()} for ${c.reference} with comments.`, { link: `/doctor/cases/${c.id}?tab=report&r=${reportId}`, caseId: c.id });
  }
  audit({ userId, actor, action: `report.qa_${outcome}`, entity: 'report', entityId: reportId, details: { version: r.current_version, comments } });
}

/** Build the branded PDF for a report version */
export async function renderReportPdf(reportId: number, v: number, signature?: { png?: Buffer | null; name: string; date: string } | null, draft = false): Promise<Buffer> {
  const r = getReport(reportId)!;
  const c = getCase(r.case_id)!;
  const spec = specialty(c.specialty_id);
  const cfg = specConfig(spec);
  const ver = version(reportId, v)!;
  const sections = parseJson<Record<string, string>>(ver.sections_json, {});
  const sources = parseJson<Source[]>(ver.sources_json, []);
  const appt = activeAppointment(c.id);
  const exam = get<{ data_json: string }>('SELECT data_json FROM exam_records WHERE case_id = ? ORDER BY id DESC LIMIT 1', [c.id]);
  const lines = examLines(cfg.exam, parseJson(exam?.data_json, {}));
  const blocks: Block[] = [
    { type: 'kv', rows: [
      ['Claimant', `${c.first_name} ${c.last_name}`], ['Date of birth', `${fmtDate(c.dob)} (aged ${age(c.dob)})`], ['Date of incident', fmtDate(c.incident_date)],
      ['Specialty', spec.name], ['Report type', c.report_type_name || ''], ['Instructing solicitor', `${c.firm_name}${c.solicitor_ref ? ' – ref ' + c.solicitor_ref : ''}`],
      ['Medicolex reference', c.reference], ['Expert', c.doctor_name || ''], ['Date of examination', appt ? fmtDateTime(appt.start_at) : '—'],
      ['Place of examination', appt ? `${appt.venue_name}, ${appt.venue_address}` : '—'], ['Report version', `${v}${r.kind !== 'main' ? ' (' + REPORT_KIND_LABEL[r.kind] + ')' : ''}`],
    ] },
    { type: 'rule' },
  ];
  if (r.request_id) {
    const req = get<{ type: string; body: string; created_at: string }>('SELECT * FROM post_requests WHERE id = ?', [r.request_id]);
    if (req) { blocks.push({ type: 'heading', text: `${REQUEST_TYPES[req.type]} received` }); blocks.push({ type: 'para', text: req.body }); }
  }
  const tplSections = sectionsFor(r.kind, cfg.template);
  let n = 0;
  for (const s of tplSections) {
    n++;
    blocks.push({ type: 'heading', text: `${n}. ${s.title}` });
    if (s.key === 'examination' && lines.length) {
      blocks.push({ type: 'table', head: ['Measure', 'Right', 'Left', 'Note'], widths: [0.46, 0.16, 0.16, 0.22],
        rows: lines.map((l) => l.single !== undefined ? [l.label, l.single, '', ''] : [l.label, l.right, l.left, l.note || '']) });
    }
    const text = (sections[s.key] || '').trim();
    if (text) blocks.push({ type: 'para', text });
  }
  if (sources.length) {
    blocks.push({ type: 'heading', text: 'Sources referred to' });
    blocks.push({ type: 'table', head: ['Ref', 'Source'], widths: [0.1, 0.9], rows: sources.map((s) => [s.ref, s.label]) });
  }
  blocks.push({ type: 'spacer', h: 10 });
  if (signature) {
    blocks.push({ type: 'heading', text: 'Signed' });
    if (signature.png) blocks.push({ type: 'image', png: signature.png, width: 160 });
    blocks.push({ type: 'para', text: `${signature.name}\nDate: ${signature.date}` });
  } else {
    blocks.push({ type: 'para', text: 'UNSIGNED DRAFT – not for release', muted: true });
  }
  return buildPdf({
    title: REPORT_KIND_LABEL[r.kind] + (r.kind === 'main' ? '' : ''),
    subtitle: `${spec.name} · ${c.first_name} ${c.last_name} · ${c.reference}`,
    footerRef: `${c.reference} · v${v}`,
    company: getSetting('company_name'),
    legalLine: `${getSetting('company_name')} is a trading name of ${getSetting('legal_name')} (Company No. ${getSetting('company_number')}). Confidential.`,
    watermark: draft ? 'DRAFT' : undefined,
  }, blocks);
}

export async function signReport(reportId: number, doctorId: number, signaturePng: Buffer | null, ip: string, actor: string) {
  const r = getReport(reportId)!;
  if (r.status !== 'awaiting_signature') throw new Error('This report is not awaiting signature.');
  const c = getCase(r.case_id)!;
  if (c.doctor_id !== doctorId) throw new Error('Only the allocated doctor can sign.');
  let sigPng = signaturePng;
  let sigFileId: string | null = null;
  if (!sigPng) {
    const d = get<{ signature_file_id: string | null }>('SELECT signature_file_id FROM doctors WHERE user_id = ?', [doctorId]);
    if (d?.signature_file_id) { sigPng = readFile(d.signature_file_id)?.data || null; sigFileId = d.signature_file_id; }
  }
  if (!sigPng) throw new Error('Please draw your signature.');
  if (!sigFileId) sigFileId = saveFile(sigPng, `signature-${reportId}-v${r.current_version}.png`, 'image/png', doctorId).id;
  const doctor = get<{ name: string; title: string | null }>('SELECT u.name, d.title FROM users u LEFT JOIN doctors d ON d.user_id = u.id WHERE u.id = ?', [doctorId])!;
  const pdf = await renderReportPdf(reportId, r.current_version, { png: sigPng, name: `${doctor.title ? doctor.title + ' ' : ''}${doctor.name}`, date: fmtDateTime(nowLocal()) });
  const pdfRow = saveFile(pdf, `${c.reference}-${r.kind}-v${r.current_version}-signed.pdf`, 'application/pdf', doctorId);
  insert('INSERT INTO signatures (report_id, version, doctor_id, signature_file_id, pdf_file_id, pdf_sha256, ip) VALUES (?,?,?,?,?,?,?)', [reportId, r.current_version, doctorId, sigFileId, pdfRow.id, sha256(pdf), ip]);
  run(`UPDATE reports SET status = 'signed' WHERE id = ?`, [reportId]);
  if (r.kind === 'main') setStatus(c.id, 'signed');
  addEvent(c.id, 'signed', `${REPORT_KIND_LABEL[r.kind]} v${r.current_version} signed by the expert (SHA-256 ${sha256(pdf).slice(0, 12)}…).`, { userId: doctorId, actor, internal: true });
  audit({ userId: doctorId, actor, action: 'report.signed', entity: 'report', entityId: reportId, details: { version: r.current_version, sha256: sha256(pdf) }, ip });
  await notifyStaff('report_signed', 'Report signed – ready to release', `The expert has signed ${c.reference}.`, { link: `/admin/cases/${c.id}?tab=report`, caseId: c.id });
}

export function latestSignature(reportId: number, v?: number) {
  return get<{ id: number; version: number; pdf_file_id: string; pdf_sha256: string; signed_at: string }>(
    `SELECT * FROM signatures WHERE report_id = ? ${v ? 'AND version = ?' : ''} ORDER BY id DESC LIMIT 1`, v ? [reportId, v] : [reportId]);
}

/** Medicolex releases a signed report to the solicitor; raises charges, invoice and doctor fee */
export async function releaseReport(reportId: number, userId: number, actor: string) {
  const r = getReport(reportId)!;
  if (r.status !== 'signed') throw new Error('Only signed reports can be released.');
  const sig = latestSignature(reportId, r.current_version);
  if (!sig) throw new Error('No signed PDF found.');
  const c = getCase(r.case_id)!;
  run(`UPDATE reports SET status = 'released', released_version = ?, released_at = ? WHERE id = ?`, [r.current_version, nowLocal(), reportId]);
  const isFirstMain = r.kind === 'main' && !c.released_at;
  if (r.kind === 'main') {
    run(`UPDATE cases SET status = 'invoiced', released_at = COALESCE(released_at, ?) WHERE id = ?`, [nowLocal(), c.id]);
    if (isFirstMain) {
      addCharge(c.id, 'report', `${c.report_type_name || 'Medico-legal report'} (${c.specialty_name})`, priceFor(c.firm_id, c.specialty_id, 'report', c.report_type_id).amount);
      if (c.turnaround === 'urgent') addCharge(c.id, 'urgent', 'Urgent turnaround surcharge', priceFor(c.firm_id, c.specialty_id, 'urgent').amount);
      if (c.doctor_id) addDoctorFee(c.doctor_id, c.id, 'report', `${c.reference} – ${c.report_type_name || 'report'}`, doctorRate(c.doctor_id, c.specialty_id, 'report'));
    }
  } else if (r.request_id) {
    const req = get<{ id: number; type: string; fee_pence: number }>('SELECT * FROM post_requests WHERE id = ?', [r.request_id])!;
    run(`UPDATE post_requests SET status = 'released', response_report_id = ? WHERE id = ?`, [reportId, req.id]);
    if (req.fee_pence > 0) addCharge(c.id, req.type, REQUEST_TYPES[req.type], req.fee_pence);
    if (c.doctor_id && req.type !== 'amendment') addDoctorFee(c.doctor_id, c.id, req.type, `${c.reference} – ${REQUEST_TYPES[req.type]}`, doctorRate(c.doctor_id, c.specialty_id, req.type));
    const open = get(`SELECT 1 FROM post_requests WHERE case_id = ? AND status IN ('submitted','with_doctor','answered')`, [c.id]);
    if (!open && c.status === 'post_report') setStatus(c.id, 'invoiced');
  }
  insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, uploaded_by, solicitor_visible) VALUES (?,?,?,?,?,1)', [c.id, sig.pdf_file_id, 'report', `${REPORT_KIND_LABEL[r.kind]} v${r.current_version} (signed)`, userId]);
  addEvent(c.id, 'released', `${REPORT_KIND_LABEL[r.kind]} released to the solicitor.`, { userId, actor });
  audit({ userId, actor, action: 'report.released', entity: 'report', entityId: reportId, details: { version: r.current_version } });
  await invoiceCaseCharges(c.id);
  await notifyFirm(c.id, 'report_released', `${REPORT_KIND_LABEL[r.kind]} ready – ${c.reference}`, `The ${REPORT_KIND_LABEL[r.kind].toLowerCase()} for your client is ready to download from the portal.`, `/solicitor/cases/${c.id}`);
  if (c.doctor_id) await notifyUser(c.doctor_id, 'report_released', 'Report released', `Your ${REPORT_KIND_LABEL[r.kind].toLowerCase()} for ${c.reference} has been released to the solicitor.`, { link: `/doctor/cases/${c.id}`, caseId: c.id });
}

/** Simple word-level diff for version comparison */
export function wordDiff(a: string, b: string): { t: 'same' | 'add' | 'del'; w: string }[] {
  const A = (a || '').split(/(\s+)/), B = (b || '').split(/(\s+)/);
  const n = A.length, m = B.length;
  if (n * m > 4_000_000) return [{ t: 'del', w: a }, { t: 'add', w: b }];
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { t: 'same' | 'add' | 'del'; w: string }[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ t: 'same', w: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', w: A[i] }); i++; }
    else { out.push({ t: 'add', w: B[j] }); j++; }
  }
  while (i < n) out.push({ t: 'del', w: A[i++] });
  while (j < m) out.push({ t: 'add', w: B[j++] });
  return out;
}

export function todayStr() { return todayLocal(); }
