'use server';
import { requireUser, isStaff, clientIp } from './auth';
import { get, insert } from './db';
import { addEvent, canViewCase, getCase, DOC_TYPES } from './cases';
import { saveUpload, pageCount, readFile } from './storage';
import { notifyFirm, notifyStaff, notifyUser } from './notify';
import { audit } from './audit';
import { guard } from './flash';
import { int, str } from './util';

function backPath(fd: FormData, fallback: string) { const b = str(fd, 'back'); return b.startsWith('/') ? b : fallback; }

export async function uploadDocumentsAction(fd: FormData) {
  const u = await requireUser();
  const caseId = int(fd, 'case_id');
  const back = backPath(fd, isStaff(u) ? `/admin/cases/${caseId}?tab=documents` : `/solicitor/cases/${caseId}?tab=documents`);
  await guard(back, async () => {
    const c = getCase(caseId);
    if (!c || !canViewCase(u, c) || u.role === 'doctor') throw new Error('Not permitted.');
    const type = str(fd, 'doc_type');
    if (!DOC_TYPES[type] || ['report', 'exam_photo', 'message_attachment'].includes(type)) throw new Error('Choose a document type.');
    const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new Error('Choose at least one file.');
    for (const f of files) {
      if (f.size > 500 * 1024 * 1024) throw new Error(`${f.name} is larger than 500 MB.`);
      const row = await saveUpload(f, u.id);
      const pages = pageCount(readFile(row.id)!.data, row.mime);
      insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, page_count, uploaded_by) VALUES (?,?,?,?,?,?)', [caseId, row.id, type, DOC_TYPES[type], pages, u.id]);
    }
    addEvent(caseId, 'documents', `${files.length} document(s) uploaded: ${DOC_TYPES[type]}.`, { userId: u.id, actor: u.name });
    audit({ userId: u.id, actor: u.email, action: 'documents.uploaded', entity: 'case', entityId: caseId, details: { count: files.length, type }, ip: await clientIp() });
    if (!isStaff(u)) await notifyStaff('documents_uploaded', 'New documents uploaded', `${files.length} document(s) uploaded to ${c.reference}.`, { link: `/admin/cases/${caseId}?tab=documents`, caseId, emailOff: true });
    if (c.doctor_id && !['awaiting_allocation', 'offered'].includes(c.status)) await notifyUser(c.doctor_id, 'documents_uploaded', 'New case documents', `New documents have been added to ${c.reference}.`, { link: `/doctor/cases/${caseId}?tab=documents`, caseId, emailOff: true });
    return `${files.length} file(s) uploaded.`;
  });
}

export async function sendMessageAction(fd: FormData) {
  const u = await requireUser();
  const caseId = int(fd, 'case_id');
  const type = str(fd, 'thread') === 'doctor' ? 'doctor' : 'solicitor';
  const base = isStaff(u) ? `/admin/cases/${caseId}?tab=${type === 'doctor' ? 'msg-doctor' : 'msg-solicitor'}` : u.role === 'doctor' ? `/doctor/cases/${caseId}?tab=messages` : `/solicitor/cases/${caseId}?tab=messages`;
  await guard(backPath(fd, base), async () => {
    const c = getCase(caseId);
    if (!c || !canViewCase(u, c)) throw new Error('Not permitted.');
    if (u.role === 'doctor' && (type !== 'doctor' || c.doctor_id !== u.id)) throw new Error('Not permitted.');
    if (['firm_admin', 'fee_earner'].includes(u.role) && type !== 'solicitor') throw new Error('Not permitted.');
    const body = str(fd, 'body');
    if (!body) throw new Error('Write a message.');
    const t = get<{ id: number }>('SELECT id FROM threads WHERE case_id = ? AND type = ?', [caseId, type])!;
    let fileId: string | null = null;
    const f = fd.get('file');
    if (f instanceof File && f.size > 0) {
      const row = await saveUpload(f, u.id);
      fileId = row.id;
      insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, page_count, uploaded_by, solicitor_visible) VALUES (?,?,?,?,?,?,?)', [caseId, row.id, 'message_attachment', `Message attachment: ${row.original_name}`, pageCount(readFile(row.id)!.data, row.mime), u.id, type === 'solicitor' ? 1 : 0]);
    }
    insert('INSERT INTO messages (thread_id, sender_id, body, file_id) VALUES (?,?,?,?)', [t.id, u.id, body, fileId]);
    audit({ userId: u.id, actor: u.email, action: 'message.sent', entity: 'case', entityId: caseId, details: { thread: type } });
    if (isStaff(u)) {
      if (type === 'solicitor') await notifyFirm(caseId, 'new_message', `New message about ${c.reference}`, 'Medicolex has sent you a message. Please sign in to read it.', `/solicitor/cases/${caseId}?tab=messages`);
      else if (c.doctor_id) await notifyUser(c.doctor_id, 'new_message', `New message about ${c.reference}`, 'Medicolex has sent you a message. Please sign in to read it.', { link: `/doctor/cases/${caseId}?tab=messages`, caseId });
    } else {
      await notifyStaff('new_message', `New message: ${c.reference}`, `${u.name} sent a message.`, { link: `/admin/cases/${caseId}?tab=${type === 'doctor' ? 'msg-doctor' : 'msg-solicitor'}`, caseId });
    }
    return 'Message sent.';
  });
}
