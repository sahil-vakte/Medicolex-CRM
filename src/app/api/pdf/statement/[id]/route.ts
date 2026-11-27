import { NextResponse } from 'next/server';
import { currentUser, isStaff } from '@/lib/auth';
import { get } from '@/lib/db';
import { statementPdf } from '@/lib/docs-pdf';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await currentUser();
  if (!u) return new NextResponse('Sign in required', { status: 401 });
  const s = get<{ doctor_id: number; number: string }>('SELECT doctor_id, number FROM doctor_statements WHERE id = ?', [Number(id)]);
  if (!s) return new NextResponse('Not found', { status: 404 });
  if (!isStaff(u) && !(u.role === 'doctor' && u.id === s.doctor_id)) return new NextResponse('Not permitted', { status: 403 });
  const pdf = await statementPdf(Number(id));
  return new NextResponse(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${s.number}.pdf"` } });
}
