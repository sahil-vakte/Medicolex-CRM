'use server';
import { redirect } from 'next/navigation';
import { get, run } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { nowUtc, sha256, str } from '@/lib/util';

export async function acceptInviteAction(fd: FormData) {
  const token = str(fd, 'token');
  const pw = str(fd, 'password');
  if (pw.length < 10 || pw !== str(fd, 'confirm')) redirect(`/invite/${token}?err=` + encodeURIComponent('Passwords must match and be at least 10 characters.'));
  const u = get<{ id: number; email: string }>('SELECT id, email FROM users WHERE invite_token_hash = ? AND invite_expires_at > ?', [sha256(token), nowUtc()]);
  if (!u) redirect(`/invite/${token}`);
  run(`UPDATE users SET password_hash = ?, status = 'active', invite_token_hash = NULL, invite_expires_at = NULL WHERE id = ?`, [hashPassword(pw), u.id]);
  audit({ userId: u.id, actor: u.email, action: 'user.activated', entity: 'user', entityId: u.id });
  redirect('/login?ok=' + encodeURIComponent('Your account is active. Please sign in.'));
}
