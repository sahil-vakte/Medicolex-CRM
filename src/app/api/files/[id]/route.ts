import { NextResponse } from 'next/server';
import { currentUser, clientIp } from '@/lib/auth';
import { canAccessFile } from '@/lib/access';
import { readFile } from '@/lib/storage';
import { audit } from '@/lib/audit';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await currentUser();
  if (!u) return new NextResponse('Sign in required', { status: 401 });
  if (!canAccessFile(u, id)) { audit({ userId: u.id, actor: u.email, action: 'file.denied', entity: 'file', entityId: id, ip: await clientIp() }); return new NextResponse('Not permitted', { status: 403 }); }
  const f = readFile(id);
  if (!f) return new NextResponse('Not found', { status: 404 });
  const inline = new URL(req.url).searchParams.get('inline') === '1';
  audit({ userId: u.id, actor: u.email, action: inline ? 'file.viewed' : 'file.downloaded', entity: 'file', entityId: id, details: { name: f.row.original_name }, ip: await clientIp() });
  return new NextResponse(new Uint8Array(f.data), {
    headers: {
      'Content-Type': f.row.mime,
      'Content-Length': String(f.data.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${f.row.original_name.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
