'use server';
import { requireSolicitor } from '@/lib/auth';
import { insert, run } from '@/lib/db';
import { canViewCase, getCase, REQUEST_TYPES, addEvent, setStatus } from '@/lib/cases';
import { markSettled } from '@/lib/finance';
import { notifyStaff } from '@/lib/notify';
import { audit } from '@/lib/audit';
import { guard } from '@/lib/flash';
import { int, str } from '@/lib/util';
import { get } from '@/lib/db';

export async function raiseRequestAction(fd: FormData) {
  const u = await requireSolicitor();
  const caseId = int(fd, 'case_id');
  await guard(`/solicitor/cases/${caseId}?tab=report`, async () => {
    const c = getCase(caseId);
    if (!c || !canViewCase(u, c)) throw new Error('Not permitted.');
    const type = str(fd, 'type');
    if (!REQUEST_TYPES[type]) throw new Error('Choose a request type.');
    const main = get<{ id: number }>(`SELECT id FROM reports WHERE case_id = ? AND kind = 'main' AND released_version IS NOT NULL`, [caseId]);
    if (!main) throw new Error('Requests can be raised once the report has been released.');
    insert('INSERT INTO post_requests (case_id, report_id, type, body, raised_by) VALUES (?,?,?,?,?)', [caseId, main.id, type, str(fd, 'body'), u.id]);
    if (['invoiced', 'closed'].includes(c.status)) setStatus(caseId, 'post_report');
    addEvent(caseId, 'request', `${REQUEST_TYPES[type]} raised by the solicitor.`, { userId: u.id, actor: u.name });
    audit({ userId: u.id, actor: u.email, action: 'request.raised', entity: 'case', entityId: caseId, details: { type } });
    await notifyStaff('request_raised', `${REQUEST_TYPES[type]} – ${c.reference}`, `${u.name} has raised ${REQUEST_TYPES[type].toLowerCase()}.`, { link: '/admin/requests', caseId });
    return 'Request submitted to Medicolex.';
  });
}

export async function markSettledAction(fd: FormData) {
  const u = await requireSolicitor();
  const caseId = int(fd, 'case_id');
  await guard(`/solicitor/cases/${caseId}?tab=invoices`, async () => {
    const c = getCase(caseId);
    if (!c || !canViewCase(u, c)) throw new Error('Not permitted.');
    await markSettled(caseId, str(fd, 'settled'), u.id, u.email);
    return 'Thank you. The claim is marked as settled and deferred invoices are now due.';
  });
}

export async function toggleShareAction(fd: FormData) {
  const u = await requireSolicitor();
  const caseId = int(fd, 'case_id');
  await guard(`/solicitor/cases/${caseId}`, () => {
    const c = getCase(caseId);
    if (!c || c.fee_earner_id !== u.id) throw new Error('Only the fee-earner can change sharing.');
    run('UPDATE cases SET shared_with_firm = ? WHERE id = ?', [c.shared_with_firm ? 0 : 1, caseId]);
    return 'Sharing updated.';
  });
}
