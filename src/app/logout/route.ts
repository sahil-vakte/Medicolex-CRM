import { appPath } from '@/lib/app-path';
import { NextResponse } from 'next/server';
import { destroySession, currentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';

export async function POST(req: Request) {
  const u = await currentUser();
  if (u) audit({ userId: u.id, actor: u.email, action: 'logout' });
  await destroySession();
  return NextResponse.redirect(new URL(appPath('/login'), req.url), 303);
}
export const GET = POST;
