import { get, insert, run } from './db';
import { readFile } from './storage';
import { parseJson } from './util';
import { addEvent } from './cases';
import { send } from './notify';

export type Segment = { start: number; end: number; speaker: string; text: string };

/**
 * Transcription provider. 'mock' produces a realistic, speaker-separated demo transcript
 * so the full workflow can be tested without a speech-to-text supplier.
 * 'openai' sends audio to OpenAI's transcription API (configure a UK GDPR DPA first).
 */
export async function transcribeRecording(recordingId: number): Promise<void> {
  const rec = get<{ id: number; case_id: number; file_id: string; created_by: number | null; label: string | null }>('SELECT * FROM recordings WHERE id = ?', [recordingId]);
  if (!rec) return;
  run(`UPDATE recordings SET status = 'transcribing' WHERE id = ?`, [recordingId]);
  const c = get<{ first_name: string; last_name: string; injury_description: string; specialty_code: string; doctor_name: string; incident_type: string; injured_side: string; occupation: string }>(
    `SELECT cl.first_name, cl.last_name, cl.occupation, c.injury_description, c.incident_type, c.injured_side, s.code AS specialty_code, u.name AS doctor_name
     FROM cases c JOIN claimants cl ON cl.id = c.claimant_id JOIN specialties s ON s.id = c.specialty_id LEFT JOIN users u ON u.id = c.doctor_id WHERE c.id = ?`, [rec.case_id])!;
  const provider = (process.env.TRANSCRIBE_PROVIDER || 'mock').toLowerCase();
  let segments: Segment[] = [];
  let providerName = 'demo';
  try {
    if (provider === 'openai' && process.env.OPENAI_API_KEY) {
      const f = readFile(rec.file_id);
      if (!f) throw new Error('Audio file missing');
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(f.data)], { type: f.row.mime }), f.row.original_name);
      form.append('model', 'whisper-1');
      form.append('response_format', 'verbose_json');
      form.append('language', 'en');
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: form });
      if (!res.ok) throw new Error(await res.text());
      const j: any = await res.json();
      // Whisper has no diarisation: alternate turns as a starting point; the doctor relabels speakers in the editor.
      segments = (j.segments || []).map((s: any, i: number) => ({ start: s.start, end: s.end, speaker: i % 2 === 0 ? 'doctor' : 'patient', text: String(s.text).trim() }));
      providerName = 'openai-whisper';
    } else {
      segments = demoTranscript(c, rec.label || '');
    }
    const speakers = { doctor: c.doctor_name || 'Doctor', patient: `${c.first_name} ${c.last_name}` };
    insert('INSERT INTO transcripts (recording_id, version, segments_json, speakers_json, is_machine, provider) VALUES (?,?,?,?,1,?)', [recordingId, 1, JSON.stringify(segments), JSON.stringify(speakers), providerName]);
    run(`UPDATE recordings SET status = 'transcribed' WHERE id = ?`, [recordingId]);
    addEvent(rec.case_id, 'transcript', `Transcript ready for recording "${rec.label || 'Recording ' + recordingId}".`, { internal: true, actor: 'System' });
    if (rec.created_by) await send({ channel: 'in_app', userId: rec.created_by, caseId: rec.case_id, template: 'transcript_ready', subject: 'Transcript ready', body: 'A transcript is ready to review.', link: `/doctor/cases/${rec.case_id}?tab=recordings` });
  } catch (e: any) {
    run(`UPDATE recordings SET status = 'failed' WHERE id = ?`, [recordingId]);
    addEvent(rec.case_id, 'transcript', `Transcription failed: ${String(e?.message || e).slice(0, 200)}`, { internal: true, actor: 'System' });
  }
}

function demoTranscript(c: { first_name: string; injury_description: string; specialty_code: string; incident_type: string; injured_side: string; occupation: string }, label: string): Segment[] {
  const side = (c.injured_side || 'right').toLowerCase();
  const hw = c.specialty_code === 'HW';
  const lines: [string, string][] = label.toLowerCase().includes('dictation') ? [
    ['doctor', `Dictation for the file. Examination completed today. The claimant was cooperative and gave a consistent history.`],
    ['doctor', hw ? `Grip strength reduced on the ${side} compared with the other side. Tinel's sign to be documented as recorded on the form.` : `Restricted active range of the ${side} shoulder, particularly abduction and external rotation, with pain at end of range.`],
    ['doctor', `Records reviewed are consistent with the account given. I will comment on prognosis after reviewing the imaging report.`],
  ] : [
    ['doctor', `Good morning ${c.first_name}. I'm the doctor instructed to prepare a report about your injury. Before we start, you've agreed to this being recorded, is that right?`],
    ['patient', `Yes, that's fine.`],
    ['doctor', `Can you tell me in your own words what happened?`],
    ['patient', (c.injury_description || 'I had an accident and hurt my arm.').slice(0, 400)],
    ['doctor', `What did you notice straight away?`],
    ['patient', hw ? `Straight away my ${side} wrist was swollen and I couldn't grip anything. I went to A&E the same day.` : `I felt a sharp pain in my ${side} shoulder and couldn't lift my arm above my head.`],
    ['doctor', `What treatment have you had since then?`],
    ['patient', hw ? `I was in a splint for six weeks, then had physiotherapy for about three months.` : `My GP gave me painkillers and referred me for physio. I had an injection in the shoulder too.`],
    ['doctor', `How are things now, day to day?`],
    ['patient', hw ? `It's better but I still struggle opening jars and doing buttons. It aches in the cold.` : `I still can't sleep on that side and reaching up to cupboards is difficult.`],
    ['doctor', `And work? You're a ${c.occupation || 'worker'}, is that right?`],
    ['patient', `Yes. I was off for about six weeks and then went back on lighter duties.`],
    ['doctor', `Any problems with this ${hw ? 'hand or wrist' : 'shoulder or elbow'} before the accident?`],
    ['patient', `No, never.`],
    ['doctor', `Thank you. I'll now examine you and take some measurements.`],
  ];
  let t = 0;
  return lines.map(([speaker, text]) => { const d = Math.max(3, Math.round(text.length / 14)); const s = { start: t, end: t + d, speaker, text }; t += d + 1; return s; });
}

export function latestTranscript(recordingId: number) {
  const t = get<{ id: number; version: number; segments_json: string; speakers_json: string; is_machine: number; provider: string; created_at: string }>(
    'SELECT * FROM transcripts WHERE recording_id = ? ORDER BY version DESC LIMIT 1', [recordingId]);
  if (!t) return null;
  return { ...t, segments: parseJson<Segment[]>(t.segments_json, []), speakers: parseJson<Record<string, string>>(t.speakers_json, {}) };
}
