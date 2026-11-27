import { NextResponse } from 'next/server';
import { all, get } from '@/lib/db';
import { currentUser, isStaff } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { parseJson } from '@/lib/util';

/** Subject access request: export everything held about a claimant on a case (JSON). Files are listed with download IDs. */
export async function GET(_req: Request, { params }: { params: Promise<{ caseId: string }> }) {
  const u = await currentUser();
  if (!u || !isStaff(u)) return new NextResponse('Not permitted', { status: 403 });
  const { caseId } = await params;
  const c = get<any>('SELECT * FROM cases WHERE id = ?', [Number(caseId)]);
  if (!c) return new NextResponse('Not found', { status: 404 });
  const data = {
    exported_at: new Date().toISOString(), case: c,
    claimant: get('SELECT * FROM claimants WHERE id = ?', [c.claimant_id]),
    appointments: all('SELECT * FROM appointments WHERE case_id = ?', [c.id]),
    consents: all('SELECT id, wording_version, wording_text, signed_name, signed_at, ip, pdf_file_id FROM consents WHERE case_id = ?', [c.id]),
    questionnaire: parseJson(get<{ answers_json: string }>('SELECT answers_json FROM questionnaires WHERE case_id = ?', [c.id])?.answers_json, null),
    examination: all('SELECT data_json, remarks, version, updated_at FROM exam_records WHERE case_id = ?', [c.id]).map((e: any) => ({ ...e, data: parseJson(e.data_json, {}) })),
    documents: all('SELECT cd.doc_type, cd.label, cd.file_id, f.original_name, f.size, cd.created_at FROM case_documents cd JOIN files f ON f.id = cd.file_id WHERE cd.case_id = ?', [c.id]),
    recordings: all('SELECT id, label, source, status, duration_sec, file_id, created_at FROM recordings WHERE case_id = ?', [c.id]),
    transcripts: all('SELECT t.recording_id, t.version, t.segments_json, t.created_at FROM transcripts t JOIN recordings r ON r.id = t.recording_id WHERE r.case_id = ?', [c.id]),
    reports: all('SELECT r.kind, r.status, rv.version, rv.sections_json, rv.created_at FROM reports r JOIN report_versions rv ON rv.report_id = r.id WHERE r.case_id = ?', [c.id]),
    timeline: all('SELECT type, message, created_at FROM case_events WHERE case_id = ?', [c.id]),
    notifications_sent: all('SELECT channel, to_address, template, subject, created_at FROM notifications WHERE case_id = ? AND user_id IS NULL', [c.id]),
  };
  audit({ userId: u.id, actor: u.email, action: 'dsr.export', entity: 'case', entityId: c.id });
  return new NextResponse(JSON.stringify(data, null, 2), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${c.reference}-subject-access.json"` } });
}
