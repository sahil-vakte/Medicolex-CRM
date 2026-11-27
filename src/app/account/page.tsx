import QRCode from 'qrcode';
import { authenticator } from 'otplib';
import RoleShell from '@/components/RoleShell';
import { Card, Flash, PageHeader, Field, Badge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { requireUser } from '@/lib/auth';
import { run } from '@/lib/db';
import { changePasswordAction, enableTotpAction, disableTotpAction, setMethodAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  const sp = await searchParams;
  let secret = u.totp_secret;
  if (!u.totp_enabled && !secret) { secret = authenticator.generateSecret(); run('UPDATE users SET totp_secret = ? WHERE id = ?', [secret, u.id]); }
  const qr = !u.totp_enabled && secret ? await QRCode.toDataURL(authenticator.keyuri(u.email, 'Medicolex', secret)) : null;
  return (
    <RoleShell user={u}>
      <PageHeader title="Account and security" subtitle={u.email} />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Two-step verification">
          <p className="mb-3 text-sm text-slate-600">Two-step verification is mandatory for everyone who signs in. Status: {u.totp_enabled ? <Badge tone="green">Authenticator app</Badge> : <Badge tone="blue">{u.twofa_method === 'sms' ? 'Text message code' : 'Email code'}</Badge>}</p>
          {u.totp_enabled ? (
            <form action={disableTotpAction}><SubmitButton className="btn" confirm="Switch back to email codes?">Turn off authenticator app</SubmitButton></form>
          ) : (
            <>
              <form action={setMethodAction} className="mb-5 flex items-end gap-2">
                <label className="block flex-1"><span className="label">Code delivery</span>
                  <select className="input" name="method" defaultValue={u.twofa_method}><option value="email">Email</option><option value="sms" disabled={!u.phone}>Text message {u.phone ? '' : '(add a mobile number first)'}</option></select>
                </label>
                <SubmitButton className="btn">Save</SubmitButton>
              </form>
              <div className="rounded-md border border-slate-200 p-4">
                <h3 className="mb-2">Use an authenticator app (recommended)</h3>
                <p className="mb-3 text-sm text-slate-600">Scan this code with Google Authenticator, Microsoft Authenticator or similar, then enter the 6-digit code.</p>
                {qr && <img src={qr} alt="Authenticator QR code" className="mb-2 h-40 w-40" />}
                <p className="mb-3 break-all text-xs text-slate-500">Key: {secret}</p>
                <form action={enableTotpAction} className="flex items-end gap-2">
                  <Field label="Code" name="code" required inputMode="numeric" maxLength={7} />
                  <SubmitButton>Turn on</SubmitButton>
                </form>
              </div>
            </>
          )}
        </Card>
        <Card title="Change password">
          <form action={changePasswordAction} className="space-y-3">
            <Field label="Current password" name="current" type="password" required />
            <Field label="New password" name="password" type="password" required minLength={10} hint="At least 10 characters." />
            <Field label="Confirm new password" name="confirm" type="password" required />
            <SubmitButton>Update password</SubmitButton>
          </form>
        </Card>
      </div>
    </RoleShell>
  );
}
