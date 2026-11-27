'use server';
import { requireSolicitor } from '@/lib/auth';
import { get, run } from '@/lib/db';
import { inviteUser } from '@/lib/invite';
import { audit } from '@/lib/audit';
import { guard } from '@/lib/flash';
import { int, str } from '@/lib/util';

const dev = () => process.env.DEV_SHOW_CODES === 'true';

export async function inviteFeeEarnerAction(fd: FormData) {
  const u = await requireSolicitor();
  await guard('/solicitor/firm', async () => {
    if (u.role !== 'firm_admin') throw new Error('Only firm admins can invite users.');
    const role = str(fd, 'role') === 'firm_admin' ? 'firm_admin' : 'fee_earner';
    const r = await inviteUser({ email: str(fd, 'email'), name: str(fd, 'name'), phone: str(fd, 'phone'), role, firmId: u.firm_id });
    audit({ userId: u.id, actor: u.email, action: 'user.invited', entity: 'user', entityId: r.id });
    return `Invitation sent.${dev() ? ' Development link: ' + r.link : ''}`;
  });
}
export async function setUserStatusAction(fd: FormData) {
  const u = await requireSolicitor();
  await guard('/solicitor/firm', () => {
    const target = get<{ firm_id: number }>('SELECT firm_id FROM users WHERE id = ?', [int(fd, 'user_id')]);
    if (u.role !== 'firm_admin' || !target || target.firm_id !== u.firm_id) throw new Error('Not permitted.');
    const status = str(fd, 'status') === 'active' ? 'active' : 'disabled';
    run('UPDATE users SET status = ? WHERE id = ?', [status, int(fd, 'user_id')]);
    if (status === 'disabled') run('DELETE FROM sessions WHERE user_id = ?', [int(fd, 'user_id')]);
    audit({ userId: u.id, actor: u.email, action: `user.${status}`, entity: 'user', entityId: int(fd, 'user_id') });
    return 'User updated.';
  });
}
export async function updateBillingAction(fd: FormData) {
  const u = await requireSolicitor();
  await guard('/solicitor/firm', () => {
    if (u.role !== 'firm_admin') throw new Error('Not permitted.');
    run('UPDATE firms SET billing_name = ?, billing_email = ?, phone = ? WHERE id = ?', [str(fd, 'billing_name'), str(fd, 'billing_email'), str(fd, 'phone'), u.firm_id]);
    audit({ userId: u.id, actor: u.email, action: 'firm.billing_updated', entity: 'firm', entityId: u.firm_id });
    return 'Billing details saved.';
  });
}
