import { get, insert, run } from './db';
import { getSetting } from './settings';

/**
 * Notifications. Every message is written to the notifications table (the outbox,
 * visible at Admin > Notifications) and, if SMTP / Twilio are configured, delivered.
 * Emails never contain clinical detail: they say what happened and link to the portal.
 */
type Channel = 'email' | 'sms' | 'in_app';

const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

async function sendEmail(to: string, subject: string, body: string, link?: string | null) {
  if (!process.env.SMTP_HOST) return { status: 'logged' as const };
  try {
    const nodemailer = (await import('nodemailer')).default;
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await t.sendMail({ from: process.env.EMAIL_FROM || 'Medicolex <no-reply@medicolex.co.uk>', to, subject, text: body + (link ? `\n\n${appUrl()}${link}` : '') });
    return { status: 'sent' as const };
  } catch (e: any) { return { status: 'failed' as const, error: String(e?.message || e) }; }
}

async function sendSms(to: string, body: string) {
  const sid = process.env.TWILIO_ACCOUNT_SID, tok = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !tok) return { status: 'logged' as const };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: process.env.SMS_FROM || getSetting('sms_sender'), Body: body }),
    });
    return res.ok ? { status: 'sent' as const } : { status: 'failed' as const, error: await res.text() };
  } catch (e: any) { return { status: 'failed' as const, error: String(e?.message || e) }; }
}

export async function send(opts: { channel: Channel; userId?: number | null; to?: string | null; caseId?: number | null; template: string; subject?: string; body: string; link?: string | null }) {
  const id = insert(`INSERT INTO notifications (user_id, case_id, channel, to_address, template, subject, body, link, status) VALUES (?,?,?,?,?,?,?,?,?)`, [
    opts.userId ?? null, opts.caseId ?? null, opts.channel, opts.to ?? null, opts.template, opts.subject ?? null, opts.body, opts.link ?? null, 'logged',
  ]);
  let r: { status: string; error?: string } = { status: 'logged' };
  if (opts.channel === 'email' && opts.to) r = await sendEmail(opts.to, opts.subject || 'Medicolex update', opts.body, opts.link);
  if (opts.channel === 'sms' && opts.to) r = await sendSms(opts.to, opts.body + (opts.link ? ` ${appUrl()}${opts.link}` : ''));
  if (r.status !== 'logged') run('UPDATE notifications SET status = ?, error = ? WHERE id = ?', [r.status, r.error ?? null, id]);
  return id;
}

/** Notify a platform user: email + in-app (+ SMS when asked). */
export async function notifyUser(userId: number, template: string, subject: string, body: string, opts: { link?: string; caseId?: number | null; sms?: boolean; emailOff?: boolean } = {}) {
  const u = get<{ email: string; phone: string | null; name: string }>('SELECT email, phone, name FROM users WHERE id = ?', [userId]);
  if (!u) return;
  const greeting = `Hello ${u.name.split(' ')[0]},\n\n`;
  await send({ channel: 'in_app', userId, caseId: opts.caseId, template, subject, body, link: opts.link });
  if (!opts.emailOff) await send({ channel: 'email', userId, to: u.email, caseId: opts.caseId, template, subject, body: greeting + body + '\n\nMedicolex', link: opts.link });
  if (opts.sms && u.phone) await send({ channel: 'sms', userId, to: u.phone, caseId: opts.caseId, template, body: `Medicolex: ${subject}.`, link: opts.link });
}

/** Notify all Medicolex staff (super admin and enabled internal roles). */
export async function notifyStaff(template: string, subject: string, body: string, opts: { link?: string; caseId?: number | null; emailOff?: boolean } = {}) {
  const { all } = await import('./db');
  const staff = all<{ id: number }>(`SELECT id FROM users WHERE role IN ('super_admin','case_manager','qa_reviewer','finance') AND status = 'active'`);
  for (const s of staff) await notifyUser(s.id, template, subject, body, opts);
}

/** Notify everyone at a firm who should see a case: the fee-earner plus firm admins. */
export async function notifyFirm(caseId: number, template: string, subject: string, body: string, link?: string) {
  const { all } = await import('./db');
  const c = get<{ firm_id: number; fee_earner_id: number }>('SELECT firm_id, fee_earner_id FROM cases WHERE id = ?', [caseId]);
  if (!c) return;
  const users = all<{ id: number }>(`SELECT id FROM users WHERE status = 'active' AND (id = ? OR (firm_id = ? AND role = 'firm_admin'))`, [c.fee_earner_id, c.firm_id]);
  for (const u of users) await notifyUser(u.id, template, subject, body, { link, caseId });
}

/** Patient notification (no account): email and SMS. */
export async function notifyPatient(caseId: number, template: string, subject: string, body: string, link?: string, smsBody?: string) {
  const p = get<{ email: string | null; phone: string | null; first_name: string }>(
    'SELECT cl.email, cl.phone, cl.first_name FROM cases c JOIN claimants cl ON cl.id = c.claimant_id WHERE c.id = ?', [caseId]);
  if (!p) return;
  if (p.email) await send({ channel: 'email', to: p.email, caseId, template, subject, body: `Dear ${p.first_name},\n\n${body}\n\nMedicolex\n${getSetting('support_phone')}`, link });
  if (p.phone) await send({ channel: 'sms', to: p.phone, caseId, template, body: smsBody || `Medicolex: ${subject}.`, link });
}
