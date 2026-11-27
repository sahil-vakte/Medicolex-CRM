'use server';
import { requireUser, checkPassword, hashPassword, verifyTotp } from '@/lib/auth';
import { run } from '@/lib/db';
import { audit } from '@/lib/audit';
import { guard } from '@/lib/flash';
import { str } from '@/lib/util';

export async function changePasswordAction(fd: FormData) {
  const u = await requireUser();
  await guard('/account', () => {
    if (!checkPassword(str(fd, 'current'), u.password_hash)) throw new Error('Current password is incorrect.');
    const pw = str(fd, 'password');
    if (pw.length < 10 || pw !== str(fd, 'confirm')) throw new Error('New passwords must match and be at least 10 characters.');
    run('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(pw), u.id]);
    run('DELETE FROM sessions WHERE user_id = ? AND id NOT IN (SELECT id FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 1)', [u.id, u.id]);
    audit({ userId: u.id, actor: u.email, action: 'user.password_changed', entity: 'user', entityId: u.id });
    return 'Password updated.';
  });
}
export async function enableTotpAction(fd: FormData) {
  const u = await requireUser();
  await guard('/account', () => {
    if (!u.totp_secret || !verifyTotp(u.totp_secret, str(fd, 'code'))) throw new Error('That code did not match. Check the time on your phone and try again.');
    run(`UPDATE users SET totp_enabled = 1, twofa_method = 'totp' WHERE id = ?`, [u.id]);
    audit({ userId: u.id, actor: u.email, action: 'user.totp_enabled', entity: 'user', entityId: u.id });
    return 'Authenticator app turned on.';
  });
}
export async function disableTotpAction() {
  const u = await requireUser();
  await guard('/account', () => {
    run(`UPDATE users SET totp_enabled = 0, totp_secret = NULL, twofa_method = 'email' WHERE id = ?`, [u.id]);
    audit({ userId: u.id, actor: u.email, action: 'user.totp_disabled', entity: 'user', entityId: u.id });
    return 'Authenticator app turned off. Codes will be sent by email.';
  });
}
export async function setMethodAction(fd: FormData) {
  const u = await requireUser();
  await guard('/account', () => {
    const m = str(fd, 'method') === 'sms' && u.phone ? 'sms' : 'email';
    run('UPDATE users SET twofa_method = ? WHERE id = ?', [m, u.id]);
    return 'Saved.';
  });
}
