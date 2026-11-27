import { NextResponse } from 'next/server';
import { currentUser, isStaff } from '@/lib/auth';
import { get } from '@/lib/db';
import { invoicePdf } from '@/lib/docs-pdf';
import { audit } from '@/lib/audit';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await currentUser();
  if (!u) return new NextResponse('Sign in required', { status: 401 });
  const inv = get<{ firm_id: number; number: string }>('SELECT firm_id, number FROM invoices WHERE id = ?', [Number(id)]);
  if (!inv) return new NextResponse('Not found', { status: 404 });
  if (!isStaff(u) && !(['firm_admin', 'fee_earner'].includes(u.role) && u.firm_id === inv.firm_id)) return new NextResponse('Not permitted', { status: 403 });
  audit({ userId: u.id, actor: u.email, action: 'invoice.downloaded', entity: 'invoice', entityId: id });
  const pdf = await invoicePdf(Number(id));
  return new NextResponse(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${inv.number}.pdf"` } });
}
