import { NextResponse } from 'next/server';
import { currentUser, clientIp } from '@/lib/auth';
import { get, insert } from '@/lib/db';
import { saveFile } from '@/lib/storage';
import { addEvent } from '@/lib/cases';
import { transcribeRecording } from '@/lib/transcribe';
import { audit } from '@/lib/audit';

/** Upload of live, offline-queued or existing audio. Recording is blocked until consent is on file. */
export async function POST(req: Request) {
  const u = await currentUser();
  if (!u || u.role !== 'doctor') return NextResponse.json({ error: 'Not permitted' }, { status: 403 });
  const fd = await req.formData();
  const caseId = Number(fd.get('caseId'));
  const c = get<{ id: number; doctor_id: number; status: string }>('SELECT id, doctor_id, status FROM cases WHERE id = ?', [caseId]);
  if (!c || c.doctor_id !== u.id) return NextResponse.json({ error: 'Not your case' }, { status: 403 });
  if (!get('SELECT 1 FROM consents WHERE case_id = ?', [caseId])) return NextResponse.json({ error: 'Consent has not been signed for this case. Recording is blocked.' }, { status: 409 });
  const file = fd.get('file') as File | null;
  if (!file || !file.size) return NextResponse.json({ error: 'No audio received' }, { status: 400 });
  const clientId = String(fd.get('clientId') || '');
  if (clientId) {
    const dup = get<{ id: number }>(`SELECT r.id FROM recordings r JOIN files f ON f.id = r.file_id WHERE r.case_id = ? AND f.original_name LIKE ?`, [caseId, `%${clientId}%`]);
    if (dup) return NextResponse.json({ ok: true, id: dup.id, duplicate: true });
  }
  const allowed = ['audio/', 'video/webm', 'application/octet-stream'];
  if (!allowed.some((a) => (file.type || 'application/octet-stream').startsWith(a))) return NextResponse.json({ error: 'Please upload an audio file (MP3, M4A, WAV or WebM).' }, { status: 400 });
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const name = clientId ? `${clientId}-${file.name || 'recording.webm'}` : file.name || 'recording.webm';
    const row = saveFile(buf, name, file.type || 'audio/webm', u.id);
    const source = String(fd.get('source') || 'live');
    const appt = get<{ id: number }>(`SELECT id FROM appointments WHERE case_id = ? AND status IN ('booked','attended') ORDER BY id DESC LIMIT 1`, [caseId]);
    const id = insert('INSERT INTO recordings (case_id, appointment_id, file_id, label, duration_sec, source, created_by) VALUES (?,?,?,?,?,?,?)', [
      caseId, appt?.id ?? null, row.id, String(fd.get('label') || 'Consultation'), Number(fd.get('duration') || 0) || null, source, u.id,
    ]);
    addEvent(caseId, 'recording', `Recording "${String(fd.get('label') || 'Consultation')}" uploaded (${source}).`, { userId: u.id, actor: u.name, internal: true });
    audit({ userId: u.id, actor: u.email, action: 'recording.uploaded', entity: 'recording', entityId: id, details: { source, size: buf.length }, ip: await clientIp() });
    void transcribeRecording(id);
    return NextResponse.json({ ok: true, id });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 400 });
  }
}
