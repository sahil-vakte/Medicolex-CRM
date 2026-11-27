import { all, get, insert, run } from './db';
import { getNum } from './settings';
import { addDays, nowUtc, todayLocal } from './util';
import type { User } from './auth';
import type { ExamSchema, QuestionnaireSchema, ReportTemplate, QaItem } from './specialty-config';
import { parseJson } from './util';

export const STATUS_LABELS: Record<string, string> = {
  awaiting_allocation: 'Awaiting allocation',
  offered: 'Offered to doctor',
  awaiting_booking: 'Accepted – awaiting booking',
  booked: 'Booked',
  attended: 'Attended',
  dna: 'Did not attend',
  drafting: 'Drafting',
  in_qa: 'In QA',
  awaiting_signature: 'Awaiting signature',
  signed: 'Signed – ready to release',
  invoiced: 'Released – invoiced',
  post_report: 'Post-report query open',
  closed: 'Paid and closed',
  on_hold: 'On hold',
  cancelled: 'Cancelled',
};
/** What the solicitor sees (internal steps collapsed) */
export const SOLICITOR_STATUS: Record<string, string> = {
  awaiting_allocation: 'Received', offered: 'Received', awaiting_booking: 'Expert appointed – awaiting booking', booked: 'Appointment booked',
  attended: 'Examined – report in preparation', dna: 'Claimant did not attend', drafting: 'Report in preparation', in_qa: 'Report in preparation',
  awaiting_signature: 'Report in preparation', signed: 'Report in preparation', invoiced: 'Report released', post_report: 'Post-report query open',
  closed: 'Completed', on_hold: 'On hold', cancelled: 'Cancelled',
};
export const STATUS_ORDER = Object.keys(STATUS_LABELS);

export const DOC_TYPES: Record<string, string> = {
  instruction: 'Letter of instruction', medical_records: 'Medical records', gp_notes: 'GP notes', imaging: 'Imaging', witness: 'Witness statement',
  ncs: 'Nerve conduction study', consent: 'Signed consent form', exam_photo: 'Examination photo', message_attachment: 'Message attachment', report: 'Report', other: 'Other',
};
export const CLAIM_TYPES = ['Employer liability (workplace accident)', 'Public liability (slip, trip or fall)', 'Road traffic accident (non-whiplash)', 'Clinical negligence', 'Criminal injuries (CICA)', 'Assault', 'Other'];
export const WHIPLASH_TYPES = ['Road traffic accident – whiplash (MedCo)'];
export const INCIDENT_TYPES = ['Fall', 'Lifting / manual handling', 'Machinery', 'Struck by object', 'Vehicle collision', 'Crush injury', 'Laceration', 'Assault', 'Sports', 'Other'];
export const REQUEST_TYPES: Record<string, string> = { part35: 'Part 35 written questions', amendment: 'Factual-accuracy amendment', addendum: 'Addendum report', reexam: 'Re-examination' };

export type CaseRow = {
  id: number; reference: string; specialty_id: number; firm_id: number; fee_earner_id: number; claimant_id: number;
  solicitor_ref: string | null; incident_date: string | null; incident_type: string | null; claim_type: string | null;
  injured_side: string | null; injury_description: string | null; report_type_id: number | null; turnaround: string;
  special_requirements: string | null; interpreter_needed: number; interpreter_language: string | null; accessibility_needs: string | null;
  status: string; prev_status: string | null; hold_reason: string | null; doctor_id: number | null; price_pence: number; dna_count: number;
  booking_reminders_sent: number; last_booking_reminder_at: string | null; target_appointment_by: string | null; target_release_by: string | null;
  shared_with_firm: number; submitted_at: string; accepted_at: string | null; attended_at: string | null; released_at: string | null;
  settled_at: string | null; closed_at: string | null; updated_at: string;
};
export type CaseFull = CaseRow & {
  specialty_name: string; specialty_code: string; firm_name: string; fee_earner_name: string; fee_earner_email: string;
  first_name: string; last_name: string; dob: string; c_email: string | null; c_phone: string | null; c_address: string | null; c_postcode: string | null;
  nhs_number: string | null; hand_dominance: string | null; occupation: string | null; report_type_name: string | null; doctor_name: string | null;
};

export const CASE_SELECT = `
  SELECT c.*, s.name AS specialty_name, s.code AS specialty_code, f.name AS firm_name, fe.name AS fee_earner_name, fe.email AS fee_earner_email,
    cl.first_name, cl.last_name, cl.dob, cl.email AS c_email, cl.phone AS c_phone, cl.address AS c_address, cl.postcode AS c_postcode,
    cl.nhs_number, cl.hand_dominance, cl.occupation, rt.name AS report_type_name, d.name AS doctor_name
  FROM cases c
  JOIN specialties s ON s.id = c.specialty_id
  JOIN firms f ON f.id = c.firm_id
  JOIN users fe ON fe.id = c.fee_earner_id
  JOIN claimants cl ON cl.id = c.claimant_id
  LEFT JOIN report_types rt ON rt.id = c.report_type_id
  LEFT JOIN users d ON d.id = c.doctor_id`;

export function getCase(id: number): CaseFull | undefined {
  return get<CaseFull>(`${CASE_SELECT} WHERE c.id = ?`, [id]);
}

export function canViewCase(u: User, c: CaseRow): boolean {
  if (['super_admin', 'case_manager', 'qa_reviewer', 'finance'].includes(u.role)) return true;
  if (u.role === 'firm_admin') return u.firm_id === c.firm_id;
  if (u.role === 'fee_earner') return u.firm_id === c.firm_id && (c.fee_earner_id === u.id || !!c.shared_with_firm);
  if (u.role === 'doctor') {
    if (c.doctor_id === u.id) return true;
    return !!get('SELECT 1 FROM offers WHERE case_id = ? AND doctor_id = ? AND status = ?', [c.id, u.id, 'pending']);
  }
  return false;
}

/** SQL filter for case lists by user */
export function caseScope(u: User): { where: string; params: unknown[] } {
  if (['super_admin', 'case_manager', 'qa_reviewer', 'finance'].includes(u.role)) return { where: '1=1', params: [] };
  if (u.role === 'firm_admin') return { where: 'c.firm_id = ?', params: [u.firm_id] };
  if (u.role === 'fee_earner') return { where: 'c.firm_id = ? AND (c.fee_earner_id = ? OR c.shared_with_firm = 1)', params: [u.firm_id, u.id] };
  return { where: 'c.doctor_id = ?', params: [u.id] };
}

export function addEvent(caseId: number, type: string, message: string, opts: { userId?: number | null; actor?: string; internal?: boolean } = {}) {
  insert('INSERT INTO case_events (case_id, user_id, actor, type, message, visible_to_solicitor) VALUES (?,?,?,?,?,?)', [
    caseId, opts.userId ?? null, opts.actor ?? null, type, message, opts.internal ? 0 : 1,
  ]);
  run('UPDATE cases SET updated_at = ? WHERE id = ?', [nowUtc(), caseId]);
}

export function setStatus(caseId: number, status: string) {
  run('UPDATE cases SET status = ?, updated_at = ? WHERE id = ?', [status, nowUtc(), caseId]);
}

export function nextReference(code: string): string {
  const year = todayLocal().slice(0, 4);
  const n = (get<{ n: number }>('SELECT COUNT(*) AS n FROM cases')?.n || 0) + 101;
  let ref = `MLX-${code}-${year}-${String(n).padStart(5, '0')}`;
  let i = n;
  while (get('SELECT 1 FROM cases WHERE reference = ?', [ref])) { i++; ref = `MLX-${code}-${year}-${String(i).padStart(5, '0')}`; }
  return ref;
}

export function targetDates(turnaround: string, from?: string) {
  const start = (from || todayLocal()).slice(0, 10);
  const urgent = turnaround === 'urgent';
  return {
    appointment: addDays(start, getNum(urgent ? 'urgent_target_appointment_days' : 'standard_target_appointment_days')),
    release: addDays(start, getNum(urgent ? 'urgent_target_release_days' : 'standard_target_release_days')),
  };
}

/** Price for a firm, honouring firm-specific overrides */
export function priceFor(firmId: number, specialtyId: number, item: string, reportTypeId?: number | null): { amount: number; label: string } {
  const pi = reportTypeId && item === 'report'
    ? get<{ id: number; amount_pence: number; label: string }>('SELECT * FROM price_items WHERE specialty_id = ? AND item = ? AND report_type_id = ?', [specialtyId, item, reportTypeId])
    : get<{ id: number; amount_pence: number; label: string }>('SELECT * FROM price_items WHERE specialty_id = ? AND item = ? AND report_type_id IS NULL', [specialtyId, item]);
  if (!pi) return { amount: 0, label: item };
  const fp = get<{ amount_pence: number }>('SELECT amount_pence FROM firm_prices WHERE firm_id = ? AND price_item_id = ?', [firmId, pi.id]);
  return { amount: fp ? fp.amount_pence : pi.amount_pence, label: pi.label };
}

export function doctorRate(doctorId: number, specialtyId: number, item: string): number {
  return get<{ amount_pence: number }>('SELECT amount_pence FROM doctor_fee_rates WHERE doctor_id = ? AND specialty_id = ? AND item = ?', [doctorId, specialtyId, item])?.amount_pence || 0;
}

export type Specialty = {
  id: number; code: string; name: string; active: number; slot_minutes: number; buffer_minutes: number;
  report_template: string; exam_schema: string; questionnaire_schema: string; qa_checklist: string;
};
export function specialty(id: number) { return get<Specialty>('SELECT * FROM specialties WHERE id = ?', [id])!; }
export function specialties(activeOnly = true) { return all<Specialty>(`SELECT * FROM specialties ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY id`); }
export function specConfig(s: Specialty) {
  return {
    template: parseJson<ReportTemplate>(s.report_template, { title: s.name, sections: [] }),
    exam: parseJson<ExamSchema>(s.exam_schema, { groups: [] }),
    questionnaire: parseJson<QuestionnaireSchema>(s.questionnaire_schema, { sections: [] }),
    qa: parseJson<QaItem[]>(s.qa_checklist, []),
  };
}

export function ensureThreads(caseId: number) {
  run('INSERT OR IGNORE INTO threads (case_id, type) VALUES (?, ?)', [caseId, 'solicitor']);
  run('INSERT OR IGNORE INTO threads (case_id, type) VALUES (?, ?)', [caseId, 'doctor']);
}

export function claimantName(c: { first_name: string; last_name: string }) { return `${c.first_name} ${c.last_name}`; }

/** Turnaround risk: 'breached' | 'at_risk' | 'ok' */
export function turnaroundRisk(c: CaseRow): 'breached' | 'at_risk' | 'ok' {
  if (['invoiced', 'post_report', 'closed', 'cancelled'].includes(c.status)) return 'ok';
  const today = todayLocal();
  const preAppointment = ['awaiting_allocation', 'offered', 'awaiting_booking', 'dna'].includes(c.status);
  const target = preAppointment ? c.target_appointment_by : c.target_release_by;
  if (!target) return 'ok';
  if (today > target) return 'breached';
  if (addDays(today, 3) >= target) return 'at_risk';
  return 'ok';
}
