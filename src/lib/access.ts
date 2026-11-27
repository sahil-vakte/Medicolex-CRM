import { get } from './db';
import { isStaff, type User } from './auth';
import { canViewCase, type CaseRow } from './cases';

/** Can this user download this stored file? Solicitors never see recordings, transcripts, photos or drafts. */
export function canAccessFile(u: User, fileId: string): boolean {
  if (isStaff(u)) return true;
  const doc = get<{ case_id: number; doc_type: string; solicitor_visible: number }>('SELECT case_id, doc_type, solicitor_visible FROM case_documents WHERE file_id = ?', [fileId]);
  if (doc) {
    const c = get<CaseRow>('SELECT * FROM cases WHERE id = ?', [doc.case_id]);
    if (!c || !canViewCase(u, c)) return false;
    if (u.role === 'doctor') return true;
    return !!doc.solicitor_visible && doc.doc_type !== 'exam_photo';
  }
  if (u.role === 'doctor') {
    const rec = get<{ case_id: number }>('SELECT case_id FROM recordings WHERE file_id = ?', [fileId]);
    if (rec) return !!get('SELECT 1 FROM cases WHERE id = ? AND doctor_id = ?', [rec.case_id, u.id]);
    if (get('SELECT 1 FROM doctors WHERE user_id = ? AND (signature_file_id = ? OR cv_file_id = ?)', [u.id, fileId, fileId])) return true;
    if (get('SELECT 1 FROM doctor_documents WHERE doctor_id = ? AND file_id = ?', [u.id, fileId])) return true;
    const sig = get<{ doctor_id: number }>('SELECT doctor_id FROM signatures WHERE pdf_file_id = ? OR signature_file_id = ?', [fileId, fileId]);
    if (sig) return sig.doctor_id === u.id;
  }
  const msg = get<{ case_id: number; type: string }>('SELECT t.case_id, t.type FROM messages m JOIN threads t ON t.id = m.thread_id WHERE m.file_id = ?', [fileId]);
  if (msg) {
    const c = get<CaseRow>('SELECT * FROM cases WHERE id = ?', [msg.case_id]);
    if (!c || !canViewCase(u, c)) return false;
    return (u.role === 'doctor' && msg.type === 'doctor') || (u.role !== 'doctor' && msg.type === 'solicitor');
  }
  return false;
}
