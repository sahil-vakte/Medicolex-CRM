import { all, get, insert, tx } from './db';
import { CLAIM_TYPES, WHIPLASH_TYPES, INCIDENT_TYPES, addEvent, ensureThreads, nextReference, priceFor, specialty, targetDates, DOC_TYPES } from './cases';
import { saveUpload, pageCount, readFile } from './storage';
import { notifyStaff, notifyUser } from './notify';
import { audit } from './audit';
import { getNum } from './settings';
import { str, int } from './util';
import type { NewCaseProps } from '@/components/NewCaseForm';

export function newCaseProps(includeFirms: boolean): Omit<NewCaseProps, 'action'> {
  const specialties = all<{ id: number; name: string; code: string }>('SELECT id, name, code FROM specialties WHERE active = 1 ORDER BY id');
  const reportTypes = all<{ id: number; name: string; specialty_id: number }>('SELECT id, name, specialty_id FROM report_types WHERE active = 1 ORDER BY id');
  const prices: Record<string, number> = {};
  for (const p of all<{ id: number; specialty_id: number; item: string; report_type_id: number | null; amount_pence: number }>('SELECT * FROM price_items')) {
    const k = p.item === 'report' ? `${p.specialty_id}:${p.report_type_id}` : `${p.specialty_id}:${p.item}`;
    prices[k] = p.amount_pence;
    for (const o of all<{ firm_id: number; amount_pence: number }>('SELECT firm_id, amount_pence FROM firm_prices WHERE price_item_id = ?', [p.id])) prices[`${o.firm_id}:${k}`] = o.amount_pence;
  }
  const firms = includeFirms ? all<{ id: number; name: string }>(`SELECT id, name FROM firms WHERE status = 'approved' ORDER BY name`).map((f) => ({
    ...f, users: all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE firm_id = ? AND status = 'active' AND role IN ('firm_admin','fee_earner') ORDER BY name`, [f.id]),
  })) : undefined;
  return { specialties, reportTypes, prices, claimTypes: CLAIM_TYPES, whiplashTypes: WHIPLASH_TYPES, incidentTypes: INCIDENT_TYPES, firms, vatRate: getNum('vat_rate') };
}

export async function createCase(fd: FormData, firmId: number, feeEarnerId: number, actor: { id: number; name: string; email: string }): Promise<{ error?: string; duplicate?: boolean; id?: number }> {
  const firm = get<{ status: string }>('SELECT status FROM firms WHERE id = ?', [firmId]);
  if (!firm || firm.status !== 'approved') return { error: 'Your firm is not approved to instruct yet.' };
  const specId = int(fd, 'specialty_id');
  const spec = specialty(specId);
  if (!spec || !spec.active) return { error: 'Choose a specialty.' };
  const claimType = str(fd, 'claim_type');
  if (WHIPLASH_TYPES.includes(claimType)) return { error: 'Whiplash road traffic accident claims must be instructed through the MedCo portal.' };
  const rtId = int(fd, 'report_type_id');
  if (!get('SELECT 1 FROM report_types WHERE id = ? AND specialty_id = ?', [rtId, specId])) return { error: 'Choose a report type for this specialty.' };
  const required = ['first_name', 'last_name', 'dob', 'address', 'postcode', 'phone', 'email', 'hand_dominance', 'solicitor_ref', 'incident_date', 'incident_type', 'injured_side', 'injury_description'];
  for (const k of required) if (!str(fd, k)) return { error: `Please complete: ${k.replace(/_/g, ' ')}.` };
  const instr = fd.getAll('doc_instruction').filter((f): f is File => f instanceof File && f.size > 0);
  if (!instr.length) return { error: 'The letter of instruction is required.' };
  const dup = get<{ reference: string }>(`SELECT c.reference FROM cases c JOIN claimants cl ON cl.id = c.claimant_id WHERE c.firm_id = ? AND lower(cl.first_name) = lower(?) AND lower(cl.last_name) = lower(?) AND cl.dob = ? AND c.incident_date = ? AND c.status != 'cancelled'`,
    [firmId, str(fd, 'first_name'), str(fd, 'last_name'), str(fd, 'dob'), str(fd, 'incident_date')]);
  if (dup && !fd.get('confirm_duplicate')) return { error: `This looks like a duplicate of ${dup.reference} (same claimant, date of birth and incident date). Tick the box to confirm it is a separate instruction.`, duplicate: true };

  const turnaround = str(fd, 'turnaround') === 'urgent' ? 'urgent' : 'standard';
  const price = priceFor(firmId, specId, 'report', rtId).amount + (turnaround === 'urgent' ? priceFor(firmId, specId, 'urgent').amount : 0);
  const t = targetDates(turnaround);
  const docs: { type: string; files: File[] }[] = [];
  for (const type of ['instruction', 'medical_records', 'gp_notes', 'imaging', 'witness', 'ncs']) {
    const files = fd.getAll(`doc_${type}`).filter((f): f is File => f instanceof File && f.size > 0);
    for (const f of files) if (f.size > 500 * 1024 * 1024) return { error: `${f.name} is larger than 500 MB.` };
    if (files.length) docs.push({ type, files });
  }
  const saved: { type: string; id: string; mime: string }[] = [];
  try {
    for (const d of docs) for (const f of d.files) { const r = await saveUpload(f, actor.id); saved.push({ type: d.type, id: r.id, mime: r.mime }); }
  } catch (e: any) { return { error: String(e?.message || e) }; }

  const id = tx(() => {
    const cl = insert('INSERT INTO claimants (first_name, last_name, dob, address, postcode, phone, email, nhs_number, hand_dominance, occupation) VALUES (?,?,?,?,?,?,?,?,?,?)', [
      str(fd, 'first_name'), str(fd, 'last_name'), str(fd, 'dob'), str(fd, 'address'), str(fd, 'postcode'), str(fd, 'phone'), str(fd, 'email'), str(fd, 'nhs_number') || null, str(fd, 'hand_dominance'), str(fd, 'occupation') || null]);
    const cid = insert(`INSERT INTO cases (reference, specialty_id, firm_id, fee_earner_id, claimant_id, solicitor_ref, incident_date, incident_type, claim_type, injured_side, injury_description, report_type_id, turnaround, special_requirements, interpreter_needed, interpreter_language, price_pence, target_appointment_by, target_release_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [nextReference(spec.code), specId, firmId, feeEarnerId, cl, str(fd, 'solicitor_ref'), str(fd, 'incident_date'), str(fd, 'incident_type'), claimType, str(fd, 'injured_side'),
      str(fd, 'injury_description'), rtId, turnaround, str(fd, 'special_requirements') || null, fd.get('interpreter_needed') ? 1 : 0, str(fd, 'interpreter_language') || null, price, t.appointment, t.release]);
    for (const s of saved) insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, page_count, uploaded_by) VALUES (?,?,?,?,?,?)', [cid, s.id, s.type, DOC_TYPES[s.type], pageCount(readFile(s.id)!.data, s.mime), actor.id]);
    ensureThreads(cid);
    return cid;
  });
  const ref = get<{ reference: string }>('SELECT reference FROM cases WHERE id = ?', [id])!.reference;
  addEvent(id, 'submitted', `Instruction received (${spec.name}, ${turnaround}). ${saved.length} document(s) uploaded.`, { userId: actor.id, actor: actor.name });
  audit({ userId: actor.id, actor: actor.email, action: 'case.created', entity: 'case', entityId: id, details: { ref } });
  await notifyStaff('case_submitted', `New instruction ${ref}`, `A new ${spec.name} instruction (${turnaround}) is waiting for allocation.`, { link: `/admin/cases/${id}`, caseId: id });
  await notifyUser(feeEarnerId, 'case_submitted', `Instruction received – ${ref}`, `Thank you. We have received your instruction (${ref}) and will appoint an expert shortly.`, { link: `/solicitor/cases/${id}`, caseId: id, emailOff: false });
  return { id };
}
