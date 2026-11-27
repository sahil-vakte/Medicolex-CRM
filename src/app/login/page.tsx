import Link from 'next/link';
import AuthFrame from './AuthFrame';
import { Flash } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { loginAction } from './actions';

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return (
    <AuthFrame title="Sign in" subtitle="For solicitors, medical experts and Medicolex staff.">
      <Flash sp={sp} />
      <form action={loginAction} className="space-y-4">
        <label className="block"><span className="label">Email</span><input className="input" name="email" type="email" required autoComplete="username" /></label>
        <label className="block"><span className="label">Password</span><input className="input" name="password" type="password" required autoComplete="current-password" /></label>
        <SubmitButton className="btn-primary w-full">Continue</SubmitButton>
      </form>
      <div className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-500">
        Solicitor firm new to Medicolex? <Link href="/register" className="link">Register your firm</Link>
      </div>
    </AuthFrame>
  );
}
