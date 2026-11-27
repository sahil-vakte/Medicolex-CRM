import { all, get } from './db';
import { getCase, specialty, specConfig, DOC_TYPES } from './cases';
import { latestTranscript } from './transcribe';
import { activeAppointment } from './booking';
import { fmtDate, fmtDateTime, parseJson, age } from './util';
import { COMMON_QUESTIONNAIRE, type ExamSchema } from './specialty-config';

export type Source = { ref: string; label: string; kind: 'document' | 'questionnaire' | 'exam' | 'transcript' | 'case'; fileId?: string; pages?: number | null; recordingId?: number };
export type DraftResult = { sections: Record<string, string>; sources: Source[]; aiFlags: Record<string, boolean>; provider: string };

const CONFIRM = '[Doctor to confirm]';

function fmtExamValue(v: any, unit?: string) {
  if (v === undefined || v === null || v === '') return '—';
  return `${v}${unit && unit !== '°' ? ' ' + unit : unit || ''}`;
}

export function examLines(schema: ExamSchema, data: Record<string, any>): { group: string; label: string; right: string; left: string; single?: string; note?: string }[] {
  const out: { group: string; label: string; right: string; left: string; single?: string; note?: string }[] = [];
  for (const g of schema.groups) for (const f of g.fields) {
    if (f.type.startsWith('bilateral')) {
      const r = data[`${f.key}_r`], l = data[`${f.key}_l`];
      if ((r === undefined || r === '') && (l === undefined || l === '')) continue;
      let note: string | undefined;
      if (f.type === 'bilateral' && r !== '' && l !== '' && !isNaN(Number(r)) && !isNaN(Number(l)) && Number(r) > 0 && Number(l) > 0 && f.unit === 'kg') {
        const lo = Math.min(Number(r), Number(l)), hi = Math.max(Number(r), Number(l));
        note = `${Math.round((1 - lo / hi) * 100)}% lower on the ${Number(r) < Number(l) ? 'right' : 'left'}`;
      }
      out.push({ group: g.title, label: f.label, right: fmtExamValue(r, f.unit), left: fmtExamValue(l, f.unit), note });
    } else {
      const v = data[f.key];
      if (v === undefined || v === '') continue;
      out.push({ group: g.title, label: f.label, right: '', left: '', single: fmtExamValue(v, f.unit) });
    }
  }
  return out;
}

export function gatherContext(caseId: number) {
  const c = getCase(caseId)!;
  const spec = specialty(c.specialty_id);
  const cfg = specConfig(spec);
  const doctor = c.doctor_id ? get<any>('SELECT u.name, d.* FROM users u LEFT JOIN doctors d ON d.user_id = u.id WHERE u.id = ?', [c.doctor_id]) : null;
  const docs = all<{ id: number; doc_type: string; label: string | null; page_count: number | null; file_id: string; original_name: string; created_at: string }>(
    `SELECT cd.*, f.original_name FROM case_documents cd JOIN files f ON f.id = cd.file_id WHERE cd.case_id = ? AND cd.doc_type NOT IN ('exam_photo','message_attachment','report','consent') ORDER BY cd.id`, [caseId]);
  const q = get<{ answers_json: string }>('SELECT answers_json FROM questionnaires WHERE case_id = ?', [caseId]);
  const answers = parseJson<Record<string, string>>(q?.answers_json, {});
  const exam = get<{ data_json: string; remarks: string | null }>('SELECT * FROM exam_records WHERE case_id = ? ORDER BY id DESC LIMIT 1', [caseId]);
  const examData = parseJson<Record<string, any>>(exam?.data_json, {});
  const recs = all<{ id: number; label: string | null }>(`SELECT id, label FROM recordings WHERE case_id = ? AND status = 'transcribed' ORDER BY id`, [caseId]);
  const transcripts = recs.map((r) => ({ rec: r, t: latestTranscript(r.id) })).filter((x) => x.t);
  const appt = activeAppointment(caseId);
  return { c, spec, cfg, doctor, docs, answers, examData, examRemarks: exam?.remarks || '', transcripts, appt };
}

function buildSources(ctx: ReturnType<typeof gatherContext>): Source[] {
  const s: Source[] = [];
  ctx.docs.forEach((d, i) => s.push({ ref: `S${i + 1}`, label: `${d.label || DOC_TYPES[d.doc_type] || d.doc_type} (${d.original_name}${d.page_count ? `, ${d.page_count} pages` : ''})`, kind: 'document', fileId: d.file_id, pages: d.page_count }));
  if (Object.keys(ctx.answers).length) s.push({ ref: 'Q1', label: 'Pre-consultation questionnaire completed by the claimant', kind: 'questionnaire' });
  if (Object.keys(ctx.examData).length) s.push({ ref: 'E1', label: 'Examination record completed by the expert', kind: 'exam' });
  ctx.transcripts.forEach((t, i) => s.push({ ref: `T${i + 1}`, label: `Consultation transcript: ${t.rec.label || 'Recording ' + t.rec.id}`, kind: 'transcript', recordingId: t.rec.id }));
  return s;
}

function patientSays(ctx: ReturnType<typeof gatherContext>, idxFrom: number, n = 2): string {
  const t = ctx.transcripts[0]?.t;
  if (!t) return '';
  const lines = t.segments.filter((s) => s.speaker === 'patient' && s.text.length > 25).slice(idxFrom, idxFrom + n);
  return lines.map((l) => `"${l.text}"`).join(' ');
}

function mockDraft(ctx: ReturnType<typeof gatherContext>): Record<string, string> {
  const { c, doctor, answers, examData, appt, docs, cfg } = ctx;
  const name = `${c.first_name} ${c.last_name}`;
  const pron = 'the claimant';
  const region = c.specialty_code === 'HW' ? 'hand and wrist' : 'shoulder and elbow';
  const side = (c.injured_side || '').toLowerCase() || CONFIRM;
  const t = ctx.transcripts.length ? ' [T1]' : '';
  const qref = Object.keys(answers).length ? ' [Q1]' : '';
  const lines = examLines(cfg.exam, examData);
  const out: Record<string, string> = {};
  out.introduction =
    `I have been instructed by ${c.firm_name}${c.solicitor_ref ? ` (reference ${c.solicitor_ref})` : ''} to prepare an independent medico-legal report on ${name}, born ${fmtDate(c.dob)} (aged ${age(c.dob)}), concerning injuries to the ${side} ${region} said to have been sustained on ${fmtDate(c.incident_date)}. [S1]\n` +
    `I examined ${name} on ${appt ? fmtDateTime(appt.start_at) : CONFIRM} at ${appt ? appt.venue_name + ', ' + appt.venue_address : CONFIRM}. Identity was confirmed by photo ID. ${CONFIRM} who else was present.\n` +
    `I have been asked to comment on diagnosis, causation, the effect of the injuries, prognosis and any recommendations for treatment.`;
  out.expert = doctor
    ? `${doctor.title ? doctor.title + ' ' : ''}${doctor.name}, ${doctor.qualifications || CONFIRM}. GMC number ${doctor.gmc_number || CONFIRM}.\n${doctor.bio || ''}\nMedico-legal training: ${doctor.ml_training || CONFIRM}.`
    : CONFIRM;
  out.documents = docs.length
    ? docs.map((d, i) => `[S${i + 1}] ${d.label || DOC_TYPES[d.doc_type]} – ${d.original_name}${d.page_count ? ` (${d.page_count} pages)` : ''}`).join('\n')
    : 'No documents were provided.';
  out.incident = `${c.injury_description || CONFIRM} [S1]\n` + (patientSays(ctx, 0, 2) ? `At interview ${pron} described the incident as follows: ${patientSays(ctx, 0, 2)}${t}` : '');
  out.treatment = `${answers.treatment || CONFIRM}${qref}\n` + (patientSays(ctx, 2, 1) ? `At interview: ${patientSays(ctx, 2, 1)}${t}` : '');
  const specificQs = parseJson<{ sections: { title: string; questions: { key: string; label: string }[] }[] }>(ctx.spec.questionnaire_schema, { sections: [] });
  const symptomLines = specificQs.sections.flatMap((s) => s.questions).filter((qq) => answers[qq.key]).map((qq) => `${qq.label} ${answers[qq.key]}`);
  out.symptoms = `${name} rates current pain at ${answers.pain_now ?? CONFIRM} out of 10.${qref}\n${symptomLines.join('\n')}${qref ? '' : ''}` + (patientSays(ctx, 3, 1) ? `\nAt interview: ${patientSays(ctx, 3, 1)}${t}` : '');
  out.impact = `Occupation: ${answers.occupation || c.occupation || CONFIRM}. Time off work: ${answers.time_off || CONFIRM}.${qref}\n${answers.daily_life || ''}\nHelp from others: ${answers.help || 'None reported'}.`;
  out.pmh = `Hand dominance: ${answers.dominance || c.hand_dominance || CONFIRM}.\nPast medical history: ${answers.pmh || 'None reported'}.\nMedication: ${answers.medication || 'None reported'}.${qref}`;
  const recordDocs = docs.map((d, i) => ({ d, ref: `S${i + 1}` })).filter((x) => ['medical_records', 'gp_notes', 'imaging', 'ncs'].includes(x.d.doc_type));
  out.records = recordDocs.length
    ? recordDocs.map((x) => `${x.d.label || DOC_TYPES[x.d.doc_type]} [${x.ref}]: ${CONFIRM} – summarise relevant entries with dates and page numbers.`).join('\n')
    : `No medical records were provided. ${CONFIRM}`;
  out.examination = lines.length
    ? lines.map((l) => l.single !== undefined ? `${l.label}: ${l.single}` : `${l.label}: right ${l.right}, left ${l.left}${l.note ? ` (${l.note})` : ''}`).join('\n') + ' [E1]' + (ctx.examRemarks ? `\n\nFurther observations: ${ctx.examRemarks}` : '')
    : `${CONFIRM} – examination findings have not been recorded.`;
  out.diagnosis = `On the balance of probabilities, ${CONFIRM} diagnosis of the ${side} ${region} injury, based on the history, examination findings and records.`;
  out.causation = `The history given is consistent with the mechanism described (${c.incident_type || 'incident'}) and with the records available. ${CONFIRM} whether, on the balance of probabilities, the injuries were caused by the index incident, and whether any pre-existing condition contributed.`;
  out.prognosis = `${CONFIRM} expected time to recovery, any permanent residual symptoms, and risk of future deterioration or osteoarthritis.`;
  out.recommendations = `${CONFIRM} any further treatment (for example physiotherapy, injection or surgical opinion), with likely cost if relevant.`;
  out.other_experts = `${CONFIRM} whether evidence from any other expert discipline is required.`;
  out.summary = `${name} sustained an injury to the ${side} ${region} on ${fmtDate(c.incident_date)}. ${CONFIRM} summary of diagnosis, causation and prognosis.`;
  return out;
}

async function anthropicDraft(ctx: ReturnType<typeof gatherContext>, base: Record<string, string>): Promise<Record<string, string> | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const sections = ctx.cfg.template.sections.filter((s) => !s.locked);
  const transcriptText = ctx.transcripts.map((x, i) => `Transcript T${i + 1}:\n` + x.t!.segments.map((s) => `${s.speaker}: ${s.text}`).join('\n')).join('\n\n');
  const prompt = `You are drafting a UK CPR Part 35 medico-legal report for an independent ${ctx.spec.name} expert. Write in British English, formal and neutral.
Never invent facts. Where information is missing, write "${CONFIRM}". Cite sources inline using the refs given, e.g. [S1], [Q1], [E1], [T1].
Return ONLY a JSON object mapping each section key to its text. Section keys and guidance:
${sections.map((s) => `- ${s.key}: ${s.title}. ${s.guidance || ''}`).join('\n')}

Case facts and a rules-based first draft (use it, improve the wording, keep every fact and citation):
${JSON.stringify(base, null, 1)}

Questionnaire answers [Q1]: ${JSON.stringify(ctx.answers)}
Examination data [E1]: ${JSON.stringify(ctx.examData)} Remarks: ${ctx.examRemarks}
${transcriptText}`;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5', max_tokens: 8000, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!res.ok) throw new Error(`AI provider error ${res.status}`);
  const j: any = await res.json();
  const text: string = j.content?.map((b: any) => b.text || '').join('') || '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  return JSON.parse(m[0]);
}

/** Produce an AI first draft. Locked sections (declaration, statement of truth) are always template text. */
export async function generateDraft(caseId: number, onlySection?: string): Promise<DraftResult> {
  const ctx = gatherContext(caseId);
  const sources = buildSources(ctx);
  const base = mockDraft(ctx);
  let provider = 'rules-based drafter';
  let drafted = base;
  if ((process.env.AI_PROVIDER || 'mock').toLowerCase() === 'anthropic') {
    try { const r = await anthropicDraft(ctx, base); if (r) { drafted = { ...base, ...r }; provider = 'anthropic'; } }
    catch { provider = 'rules-based drafter (AI provider unavailable)'; }
  }
  const sections: Record<string, string> = {};
  const aiFlags: Record<string, boolean> = {};
  for (const s of ctx.cfg.template.sections) {
    if (s.locked) { sections[s.key] = s.fixed_text || ''; continue; }
    if (onlySection && s.key !== onlySection) continue;
    sections[s.key] = drafted[s.key] ?? CONFIRM;
    aiFlags[s.key] = true;
  }
  return { sections, sources, aiFlags, provider };
}

export { COMMON_QUESTIONNAIRE };
