import { NextResponse } from 'next/server';
import { currentUser, isStaff } from '@/lib/auth';
import { all } from '@/lib/db';
import { audit } from '@/lib/audit';

const QUERIES: Record<string, string> = {
  invoices: `SELECT i.number, f.name AS firm, i.issue_date, i.due_date, i.terms, i.status, i.subtotal_pence/100.0 AS subtotal, i.vat_pence/100.0 AS vat, i.total_pence/100.0 AS total,
    i.credited_pence/100.0 AS credited, i.paid_pence/100.0 AS paid, (i.total_pence - i.credited_pence - i.paid_pence)/100.0 AS balance FROM invoices i JOIN firms f ON f.id = i.firm_id ORDER BY i.id`,
  payments: `SELECT p.paid_at, i.number AS invoice, f.name AS firm, p.method, p.reference, p.amount_pence/100.0 AS amount FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN firms f ON f.id = i.firm_id ORDER BY p.id`,
  'doctor-fees': `SELECT e.created_at, u.name AS doctor, c.reference, e.item, e.description, e.amount_pence/100.0 AS amount, s.number AS statement, s.status AS statement_status
    FROM doctor_fee_entries e JOIN users u ON u.id = e.doctor_id LEFT JOIN cases c ON c.id = e.case_id LEFT JOIN doctor_statements s ON s.id = e.statement_id ORDER BY e.id`,
  cases: `SELECT c.reference, s.name AS specialty, f.name AS firm, c.status, c.turnaround, c.submitted_at, c.accepted_at, c.attended_at, c.released_at, c.target_appointment_by, c.target_release_by, d.name AS doctor
    FROM cases c JOIN specialties s ON s.id = c.specialty_id JOIN firms f ON f.id = c.firm_id LEFT JOIN users d ON d.id = c.doctor_id ORDER BY c.id`,
};

function csv(rows: Record<string, unknown>[]) {
  if (!rows.length) return '';
  const head = Object.keys(rows[0]);
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [head.join(','), ...rows.map((r) => head.map((h) => esc(r[h])).join(','))].join('\n');
}

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const u = await currentUser();
  if (!u || !isStaff(u)) return new NextResponse('Not permitted', { status: 403 });
  const q = QUERIES[kind];
  if (!q) return new NextResponse('Unknown export', { status: 404 });
  audit({ userId: u.id, actor: u.email, action: 'export.csv', entity: 'export', entityId: kind });
  return new NextResponse(csv(all(q)), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="medicolex-${kind}.csv"` } });
}
