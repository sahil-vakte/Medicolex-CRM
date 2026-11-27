import { NextResponse } from 'next/server';
import { currentUser, isStaff } from '@/lib/auth';
import { get } from '@/lib/db';
import { getReport, renderReportPdf } from '@/lib/reports';
import { audit } from '@/lib/audit';

/** Unsigned draft preview: staff and the allocated doctor only */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await currentUser();
  if (!u) return new NextResponse('Sign in required', { status: 401 });
  const r = getReport(Number(id));
  if (!r) return new NextResponse('Not found', { status: 404 });
  const c = get<{ doctor_id: number; reference: string }>('SELECT doctor_id, reference FROM cases WHERE id = ?', [r.case_id])!;
  if (!isStaff(u) && !(u.role === 'doctor' && c.doctor_id === u.id)) return new NextResponse('Not permitted', { status: 403 });
  const v = Number(new URL(req.url).searchParams.get('v')) || r.current_version;
  const pdf = await renderReportPdf(r.id, v, null, true);
  audit({ userId: u.id, actor: u.email, action: 'report.preview', entity: 'report', entityId: r.id, details: { v } });
  return new NextResponse(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${c.reference}-draft-v${v}.pdf"`, 'Cache-Control': 'no-store' } });
}
