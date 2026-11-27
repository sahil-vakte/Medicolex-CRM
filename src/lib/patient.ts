import { appPath } from './app-path';
import { cookies } from 'next/headers';
import { get, run } from './db';
import { nowUtc, sha256, utcPlus, randomToken } from './util';

export type MagicLink = { id: number; case_id: number; expires_at: string; dob_attempts: number; locked: number; revoked: number; session_hash: string | null; session_expires_at: string | null };

export function findLink(token: string): MagicLink | undefined {
  return get<MagicLink>('SELECT * FROM magic_links WHERE token_hash = ?', [sha256(token)]);
}
export function linkProblem(l?: MagicLink): string | null {
  if (!l) return 'This link is not valid.';
  if (l.revoked) return 'This link has been replaced by a newer one. Please use the most recent link we sent you.';
  if (l.locked) return 'This link has been locked after too many incorrect attempts. Please call Medicolex.';
  if (l.expires_at < nowUtc()) return 'This link has expired. Please call Medicolex for a new link.';
  return null;
}
const cookieName = (id: number) => `mlx_p_${id}`;
export async function patientVerified(l: MagicLink): Promise<boolean> {
  const c = await cookies();
  const v = c.get(cookieName(l.id))?.value;
  return !!v && !!l.session_hash && sha256(v) === l.session_hash && (l.session_expires_at || '') > nowUtc();
}
export async function startPatientSession(l: MagicLink) {
  const t = randomToken();
  run('UPDATE magic_links SET session_hash = ?, session_expires_at = ?, dob_attempts = 0, last_used_at = ? WHERE id = ?', [sha256(t), utcPlus(120), nowUtc(), l.id]);
  (await cookies()).set(cookieName(l.id), t, { httpOnly: true, sameSite: 'lax', path: appPath('/p'), maxAge: 7200, secure: process.env.NODE_ENV === 'production' && (process.env.APP_URL || '').startsWith('https') });
}
