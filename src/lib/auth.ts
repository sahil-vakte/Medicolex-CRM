import 'server-only';
import bcrypt from 'bcryptjs';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { authenticator } from 'otplib';
import { get, insert, run } from './db';
import { nowUtc, randomCode, randomToken, sha256, utcPlus } from './util';
import { audit } from './audit';

export type Role = 'super_admin' | 'case_manager' | 'qa_reviewer' | 'finance' | 'firm_admin' | 'fee_earner' | 'doctor';
export const STAFF_ROLES: Role[] = ['super_admin', 'case_manager', 'qa_reviewer', 'finance'];

export type User = {
  id: number; email: string; name: string; phone: string | null; role: Role; firm_id: number | null; status: string;
  twofa_method: string; totp_secret: string | null; totp_enabled: number; password_hash: string | null;
  failed_logins: number; locked_until: string | null; last_login_at: string | null;
};

const COOKIE = 'mlx_session';
const IDLE_MIN = () => Number(process.env.SESSION_IDLE_MINUTES || 30);

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || '127.0.0.1';
}

export function hashPassword(pw: string) { return bcrypt.hashSync(pw, 10); }
export function checkPassword(pw: string, hash: string | null) { return !!hash && bcrypt.compareSync(pw, hash); }

export function homeFor(role: Role): string {
  if (STAFF_ROLES.includes(role)) return '/admin';
  if (role === 'doctor') return '/doctor';
  return '/solicitor';
}

export async function createSession(userId: number) {
  const token = randomToken();
  const h = await headers();
  insert('INSERT INTO sessions (token_hash, user_id, twofa_passed, ip, user_agent, expires_at) VALUES (?,?,?,?,?,?)', [
    sha256(token), userId, 0, await clientIp(), h.get('user-agent') || '', utcPlus(12 * 60),
  ]);
  const c = await cookies();
  c.set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && (process.env.APP_URL || '').startsWith('https'), path: '/', maxAge: 12 * 3600 });
}

type SessionRow = { id: number; user_id: number; twofa_passed: number; last_seen_at: string; expires_at: string };

async function loadSession(): Promise<{ s: SessionRow; u: User } | null> {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (!token) return null;
  const s = get<SessionRow>('SELECT * FROM sessions WHERE token_hash = ?', [sha256(token)]);
  if (!s) return null;
  const idleLimit = new Date(Date.now() - IDLE_MIN() * 60000).toISOString().replace('T', ' ').slice(0, 19);
  if (s.expires_at < nowUtc() || s.last_seen_at < idleLimit) {
    run('DELETE FROM sessions WHERE id = ?', [s.id]);
    return null;
  }
  const u = get<User>('SELECT * FROM users WHERE id = ?', [s.user_id]);
  if (!u || u.status !== 'active') return null;
  run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [nowUtc(), s.id]);
  return { s, u };
}

/** Fully authenticated user (password + 2FA) or null */
export async function currentUser(): Promise<User | null> {
  const r = await loadSession();
  if (!r || !r.s.twofa_passed) return null;
  return r.u;
}
/** Session awaiting 2FA */
export async function pendingUser(): Promise<User | null> {
  const r = await loadSession();
  if (!r) return null;
  return r.u;
}
export async function markTwofaPassed() {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (token) run('UPDATE sessions SET twofa_passed = 1 WHERE token_hash = ?', [sha256(token)]);
}
export async function destroySession() {
  const c = await cookies();
  const token = c.get(COOKIE)?.value;
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  c.delete(COOKIE);
}

export async function requireUser(roles?: Role[]): Promise<User> {
  const u = await currentUser();
  if (!u) redirect('/login');
  if (roles && !roles.includes(u.role)) redirect(homeFor(u.role));
  return u;
}
export const requireStaff = () => requireUser(STAFF_ROLES);
export const requireSolicitor = () => requireUser(['firm_admin', 'fee_earner']);
export const requireDoctor = () => requireUser(['doctor']);

export function isStaff(u: User) { return STAFF_ROLES.includes(u.role); }

/** One-time login code by email or SMS (2FA fallback). Returns the code for dev display. */
export function issueLoginCode(userId: number): string {
  const code = randomCode();
  run('UPDATE login_codes SET used = 1 WHERE user_id = ? AND used = 0', [userId]);
  insert('INSERT INTO login_codes (user_id, code_hash, expires_at) VALUES (?,?,?)', [userId, sha256(code), utcPlus(10)]);
  return code;
}
export function verifyLoginCode(userId: number, code: string): boolean {
  const r = get<{ id: number }>('SELECT id FROM login_codes WHERE user_id = ? AND code_hash = ? AND used = 0 AND expires_at > ?', [userId, sha256(code.trim()), nowUtc()]);
  if (!r) return false;
  run('UPDATE login_codes SET used = 1 WHERE id = ?', [r.id]);
  return true;
}
export function verifyTotp(secret: string, code: string) {
  authenticator.options = { window: 1 };
  return authenticator.check(code.replace(/\s/g, ''), secret);
}
export function recordFailedLogin(u: User, ip: string) {
  const n = u.failed_logins + 1;
  const lock = n >= 5 ? utcPlus(15) : null;
  run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', [lock ? 0 : n, lock, u.id]);
  audit({ userId: u.id, actor: u.email, action: lock ? 'login.locked' : 'login.failed', entity: 'user', entityId: u.id, ip });
}
