import { get, insert, run } from './db';
import { randomToken, sha256, utcPlus } from './util';
import { send } from './notify';

/** Create (or re-invite) a user and email them a link to set their password. Returns the invite link. */
export async function inviteUser(opts: { email: string; name: string; phone?: string | null; role: string; firmId?: number | null }): Promise<{ id: number; link: string }> {
  const token = randomToken(24);
  const existing = get<{ id: number; status: string }>('SELECT id, status FROM users WHERE email = ?', [opts.email.toLowerCase()]);
  let id: number;
  if (existing) {
    if (existing.status === 'active') throw new Error('A user with that email already exists.');
    id = existing.id;
    run(`UPDATE users SET invite_token_hash = ?, invite_expires_at = ?, status = 'invited' WHERE id = ?`, [sha256(token), utcPlus(7 * 24 * 60), id]);
  } else {
    id = insert(`INSERT INTO users (email, name, phone, role, firm_id, status, invite_token_hash, invite_expires_at) VALUES (?,?,?,?,?, 'invited', ?, ?)`,
      [opts.email.toLowerCase(), opts.name, opts.phone || null, opts.role, opts.firmId ?? null, sha256(token), utcPlus(7 * 24 * 60)]);
  }
  const link = `/invite/${token}`;
  await send({ channel: 'email', userId: id, to: opts.email, template: 'invite', subject: 'You have been invited to Medicolex', body: `Hello ${opts.name},\n\nYou have been invited to the Medicolex platform. Use the link below to set your password. The link expires in 7 days.`, link });
  return { id, link };
}
