import AuthFrame from '../../login/AuthFrame';
import { Flash, Field } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { get } from '@/lib/db';
import { sha256, nowUtc } from '@/lib/util';
import { acceptInviteAction } from './actions';

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const u = get<{ name: string; email: string }>('SELECT name, email FROM users WHERE invite_token_hash = ? AND invite_expires_at > ?', [sha256(token), nowUtc()]);
  if (!u) return <AuthFrame title="Invitation expired"><p className="text-sm text-slate-600">This invitation link is not valid or has expired. Please ask Medicolex or your firm admin to send a new one.</p></AuthFrame>;
  return (
    <AuthFrame title={`Welcome, ${u.name}`} subtitle={`Set a password for ${u.email}.`}>
      <Flash sp={sp} />
      <form action={acceptInviteAction} className="space-y-3">
        <input type="hidden" name="token" value={token} />
        <Field label="Password" name="password" type="password" required minLength={10} hint="At least 10 characters." />
        <Field label="Confirm password" name="confirm" type="password" required minLength={10} />
        <SubmitButton className="btn-primary w-full">Activate account</SubmitButton>
      </form>
    </AuthFrame>
  );
}
