'use server';
import { redirect } from 'next/navigation';
import { get, run } from '@/lib/db';
import { checkPassword, clientIp, createSession, destroySession, homeFor, issueLoginCode, markTwofaPassed, pendingUser, recordFailedLogin, verifyLoginCode, verifyTotp, type User } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { send } from '@/lib/notify';
import { nowUtc, str } from '@/lib/util';

const dev = () => process.env.DEV_SHOW_CODES === 'true';

async function sendCode(u: User): Promise<string> {
  const code = issueLoginCode(u.id);
  if (u.twofa_method === 'sms' && u.phone) await send({ channel: 'sms', userId: u.id, to: u.phone, template: 'login_code', body: `Your Medicolex sign-in code is ${code}. It expires in 10 minutes.` });
  else await send({ channel: 'email', userId: u.id, to: u.email, template: 'login_code', subject: 'Your Medicolex sign-in code', body: `Your sign-in code is ${code}. It expires in 10 minutes. If you did not try to sign in, contact Medicolex.` });
  return code;
}

export async function loginAction(fd: FormData) {
  const email = str(fd, 'email').toLowerCase();
  const password = str(fd, 'password');
  const ip = await clientIp();
  const u = get<User>('SELECT * FROM users WHERE email = ?', [email]);
  if (!u || u.status !== 'active') { audit({ actor: email, action: 'login.unknown', ip }); redirect('/login?err=' + encodeURIComponent('Email or password is incorrect.')); }
  if (u.locked_until && u.locked_until > nowUtc()) redirect('/login?err=' + encodeURIComponent('Too many failed attempts. Your account is locked for 15 minutes.'));
  if (!checkPassword(password, u.password_hash)) { recordFailedLogin(u, ip); redirect('/login?err=' + encodeURIComponent('Email or password is incorrect.')); }
  run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [u.id]);
  await createSession(u.id);
  if (u.totp_enabled && u.totp_secret) redirect('/login/verify?m=totp');
  const code = await sendCode(u);
  redirect('/login/verify?m=' + (u.twofa_method === 'sms' && u.phone ? 'sms' : 'email') + (dev() ? '&devcode=' + encodeURIComponent('your sign-in code is ' + code) : ''));
}

export async function verifyAction(fd: FormData) {
  const u = await pendingUser();
  if (!u) redirect('/login?err=' + encodeURIComponent('Your session expired. Please sign in again.'));
  const code = str(fd, 'code');
  const method = str(fd, 'method');
  const ip = await clientIp();
  const ok = method === 'totp' && u.totp_secret ? verifyTotp(u.totp_secret, code) : verifyLoginCode(u.id, code);
  if (!ok) { recordFailedLogin(u, ip); redirect(`/login/verify?m=${method}&err=` + encodeURIComponent('That code is not valid or has expired.')); }
  await markTwofaPassed();
  run('UPDATE users SET last_login_at = ?, failed_logins = 0 WHERE id = ?', [nowUtc(), u.id]);
  audit({ userId: u.id, actor: u.email, action: 'login.success', entity: 'user', entityId: u.id, ip, details: { method } });
  redirect(homeFor(u.role));
}

export async function resendCodeAction() {
  const u = await pendingUser();
  if (!u) redirect('/login');
  const code = await sendCode(u);
  redirect('/login/verify?m=email&ok=' + encodeURIComponent('A new code has been sent.') + (dev() ? '&devcode=' + encodeURIComponent('your sign-in code is ' + code) : ''));
}

export async function logoutAction() {
  await destroySession();
  redirect('/login');
}
