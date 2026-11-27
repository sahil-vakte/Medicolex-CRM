'use server';
import { redirect } from 'next/navigation';
import { get, insert } from '@/lib/db';
import { hashPassword, clientIp } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { notifyStaff } from '@/lib/notify';
import { str } from '@/lib/util';

export async function registerFirmAction(fd: FormData) {
  const email = str(fd, 'email').toLowerCase();
  const pw = str(fd, 'password');
  if (pw.length < 10) redirect('/register?err=' + encodeURIComponent('Password must be at least 10 characters.'));
  if (get('SELECT 1 FROM users WHERE email = ?', [email])) redirect('/register?err=' + encodeURIComponent('An account with that email already exists.'));
  const firmId = insert(`INSERT INTO firms (name, sra_number, address, postcode, phone, billing_name, billing_email, status) VALUES (?,?,?,?,?,?,?, 'pending')`, [
    str(fd, 'firm_name'), str(fd, 'sra_number'), str(fd, 'address'), str(fd, 'postcode'), str(fd, 'phone'), str(fd, 'billing_name'), str(fd, 'billing_email'),
  ]);
  const uid = insert(`INSERT INTO users (email, password_hash, name, phone, role, firm_id, status) VALUES (?,?,?,?, 'firm_admin', ?, 'disabled')`, [email, hashPassword(pw), str(fd, 'name'), str(fd, 'mobile') || null, firmId]);
  audit({ userId: uid, actor: email, action: 'firm.registered', entity: 'firm', entityId: firmId, ip: await clientIp() });
  await notifyStaff('firm_registered', 'New firm registration', `${str(fd, 'firm_name')} (SRA ${str(fd, 'sra_number')}) has registered and is awaiting approval.`, { link: `/admin/firms/${firmId}` });
  redirect('/register?done=1');
}
