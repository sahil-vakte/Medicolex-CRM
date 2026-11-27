import AuthFrame from '../AuthFrame';
import { Flash } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { verifyAction, resendCodeAction } from '../actions';
import { redirect } from 'next/navigation';
import { pendingUser } from '@/lib/auth';

export default async function VerifyPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const u = await pendingUser();
  if (!u) redirect('/login');
  const m = sp.m || 'email';
  const msg = m === 'totp' ? 'Enter the 6-digit code from your authenticator app.' : m === 'sms' ? 'We have sent a 6-digit code by text message.' : `We have sent a 6-digit code to ${u.email}.`;
  return (
    <AuthFrame title="Two-step verification" subtitle={msg}>
      <Flash sp={sp} />
      <form action={verifyAction} className="space-y-4">
        <input type="hidden" name="method" value={m} />
        <input className="input text-center text-2xl tracking-[0.5em]" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus autoComplete="one-time-code" />
        <SubmitButton className="btn-primary w-full">Verify and sign in</SubmitButton>
      </form>
      {m !== 'totp' && <form action={resendCodeAction} className="mt-3 text-center"><button className="text-sm text-brand-700 underline">Send a new code</button></form>}
      {m === 'totp' && <form action={resendCodeAction} className="mt-3 text-center"><button className="text-sm text-brand-700 underline">Lost your device? Email me a code instead</button></form>}
    </AuthFrame>
  );
}
