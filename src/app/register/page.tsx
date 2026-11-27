import AuthFrame from '../login/AuthFrame';
import { Flash, Field } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { registerFirmAction } from './actions';

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  if (sp.done) return (
    <AuthFrame title="Thank you" subtitle="Your registration has been received.">
      <p className="text-sm text-slate-600">Medicolex will check your firm's details, including your SRA number, and email you when your account is approved. You can then sign in and send instructions.</p>
    </AuthFrame>
  );
  return (
    <AuthFrame title="Register your firm" subtitle="Medicolex approves every firm before it can instruct.">
      <Flash sp={sp} />
      <form action={registerFirmAction} className="space-y-3">
        <Field label="Firm name" name="firm_name" required />
        <Field label="SRA number" name="sra_number" required />
        <Field label="Office address" name="address" required />
        <div className="grid grid-cols-2 gap-3"><Field label="Postcode" name="postcode" required /><Field label="Phone" name="phone" required /></div>
        <Field label="Billing contact name" name="billing_name" required />
        <Field label="Billing email" name="billing_email" type="email" required />
        <hr className="my-2" />
        <p className="text-sm font-medium text-slate-700">Your firm admin account</p>
        <Field label="Your name" name="name" required />
        <Field label="Your email" name="email" type="email" required />
        <Field label="Mobile (for sign-in codes)" name="mobile" />
        <Field label="Password" name="password" type="password" required minLength={10} hint="At least 10 characters." />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="terms" required className="mt-1" /> I confirm I am authorised to register this firm and accept the Medicolex terms of business and privacy notice.</label>
        <SubmitButton className="btn-primary w-full">Submit registration</SubmitButton>
      </form>
    </AuthFrame>
  );
}
