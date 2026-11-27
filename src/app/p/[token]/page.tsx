import BrandLogo from '@/components/BrandLogo';
import Link from 'next/link';
import { get } from '@/lib/db';
import { getCase, specConfig, specialty } from '@/lib/cases';
import { activeAppointment, openSlotsForCase } from '@/lib/booking';
import { findLink, linkProblem, patientVerified } from '@/lib/patient';
import { getNum, getSetting } from '@/lib/settings';
import { COMMON_QUESTIONNAIRE } from '@/lib/specialty-config';
import { fmtDate, fmtDateTime, hoursUntil, parseJson } from '@/lib/util';
import { Flash } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import SignaturePad from '@/components/SignaturePad';
import { verifyDobAction, detailsAction, consentAction, questionnaireAction, bookAction, cancelAction } from './actions';

export const dynamic = 'force-dynamic';

function Frame({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="patient-header"><div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-4"><BrandLogo /><span className="rounded-lg bg-accent-50 px-3 py-2 text-xs font-bold text-accent-600">Your patient portal</span></div></header>
      <main className="mx-auto max-w-2xl px-4 py-8 sm:py-12">{title && <h1 className="mb-4">{title}</h1>}{children}</main>
      <footer className="mx-auto max-w-2xl px-4 pb-8 text-xs text-slate-500">Need help? Call {getSetting('support_phone')} or email {getSetting('support_email')}. Your information is held securely in the UK under UK GDPR.</footer>
    </div>
  );
}

export default async function PatientPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const link = findLink(token);
  const problem = linkProblem(link);
  if (problem) return <Frame title="Link problem"><div className="card-pad text-sm">{problem}</div></Frame>;
  const c = getCase(link!.case_id)!;
  if (!(await patientVerified(link!))) {
    return (
      <Frame title={`Hello ${c.first_name}`}>
        <Flash sp={sp} />
        <div className="card-pad">
          <p className="mb-4 text-sm text-slate-600">To protect your information, please enter your date of birth.</p>
          <form action={verifyDobAction} className="space-y-3">
            <input type="hidden" name="token" value={token} />
            <label className="block"><span className="label">Date of birth</span><input type="date" name="dob" className="input" required /></label>
            <SubmitButton className="btn-primary w-full">Continue</SubmitButton>
          </form>
        </div>
      </Frame>
    );
  }
  if (['cancelled', 'closed', 'on_hold'].includes(c.status)) return <Frame title="No action needed"><div className="card-pad text-sm">There is nothing to do on this link at the moment. If you have questions, please call Medicolex.</div></Frame>;

  const consent = get<{ signed_at: string }>('SELECT signed_at FROM consents WHERE case_id = ? ORDER BY id DESC LIMIT 1', [c.id]);
  const q = get<{ answers_json: string }>('SELECT answers_json FROM questionnaires WHERE case_id = ?', [c.id]);
  const appt = activeAppointment(c.id);
  const detailsDone = !!get(`SELECT 1 FROM case_events WHERE case_id = ? AND type = 'patient_details'`, [c.id]);
  const steps = [
    { key: 'details', label: 'Your details', done: detailsDone },
    { key: 'consent', label: 'Consent', done: !!consent },
    { key: 'questionnaire', label: 'Questionnaire', done: !!q },
    { key: 'booking', label: 'Appointment', done: !!appt && appt.status === 'booked' },
  ];
  const step = sp.step || steps.find((s) => !s.done)?.key || 'summary';
  const base = `/p/${token}`;
  const spec = specialty(c.specialty_id);
  const cutoff = getNum('patient_change_cutoff_hours') || 48;

  return (
    <Frame>
      <Flash sp={sp} />
      <ol className="mb-6 grid grid-cols-4 gap-2 text-center text-xs">
        {steps.map((s, i) => (
          <li key={s.key}><Link href={`${base}?step=${s.key}`} className={`block rounded-md border px-1 py-2 no-underline ${step === s.key ? 'border-brand-600 bg-brand-50 font-semibold text-brand-800' : s.done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-500'}`}>{s.done ? '✓ ' : `${i + 1}. `}{s.label}</Link></li>
        ))}
      </ol>

      {step === 'details' && (
        <div className="card-pad">
          <h2 className="mb-1">Check your details</h2>
          <p className="mb-4 text-sm text-slate-600">Your solicitor, {c.firm_name}, has asked us to arrange a {spec.name.toLowerCase()} medical examination for your claim.</p>
          <form action={detailsAction} className="space-y-3">
            <input type="hidden" name="token" value={token} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">Mobile</span><input className="input" name="phone" defaultValue={c.c_phone || ''} required /></label>
              <label className="block"><span className="label">Email</span><input className="input" type="email" name="email" defaultValue={c.c_email || ''} required /></label>
              <label className="block sm:col-span-2"><span className="label">Address</span><input className="input" name="address" defaultValue={c.c_address || ''} required /></label>
              <label className="block"><span className="label">Postcode</span><input className="input" name="postcode" defaultValue={c.c_postcode || ''} required /></label>
            </div>
            <label className="block"><span className="label">Do you have any access or accessibility needs?</span><textarea className="input" name="accessibility" rows={2} defaultValue={c.accessibility_needs || ''} placeholder="e.g. wheelchair user, need a ground-floor room" /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="interpreter" defaultChecked={!!c.interpreter_needed} /> I need an interpreter</label>
            <label className="block"><span className="label">Language (if you need an interpreter)</span><input className="input" name="language" defaultValue={c.interpreter_language || ''} /></label>
            <SubmitButton className="btn-primary w-full">Save and continue</SubmitButton>
          </form>
        </div>
      )}

      {step === 'consent' && (
        <div className="card-pad">
          <h2 className="mb-1">Your consent</h2>
          {consent ? <p className="text-sm text-emerald-700">You signed the consent form on {fmtDateTime(consent.signed_at.replace(' ', 'T'))}. Thank you.</p> : (
            <form action={consentAction} className="space-y-4">
              <input type="hidden" name="token" value={token} />
              <p className="text-sm text-slate-600">Please read each statement and tick to agree. You can ask questions at your appointment.</p>
              {getSetting('consent_wording').split('\n').filter(Boolean).map((line, i) => (
                <label key={i} className="flex items-start gap-3 rounded-md border border-slate-200 p-3 text-sm"><input type="checkbox" name={`c${i}`} required className="mt-1" /> <span>{line}</span></label>
              ))}
              <label className="block"><span className="label">Type your full name</span><input className="input" name="signed_name" required defaultValue={`${c.first_name} ${c.last_name}`} /></label>
              <div><span className="label">Signature</span><SignaturePad /></div>
              <SubmitButton className="btn-primary w-full">Sign consent</SubmitButton>
              <p className="hint">Consent wording version {getSetting('consent_version')}.</p>
            </form>
          )}
        </div>
      )}

      {step === 'questionnaire' && (
        <div className="card-pad">
          <h2 className="mb-1">About your injury</h2>
          <p className="mb-4 text-sm text-slate-600">This helps the doctor prepare. It takes about 10 minutes.</p>
          <form action={questionnaireAction} className="space-y-6">
            <input type="hidden" name="token" value={token} />
            {[...COMMON_QUESTIONNAIRE.sections, ...specConfig(spec).questionnaire.sections].map((s) => (
              <fieldset key={s.title} className="space-y-3">
                <legend className="mb-1 text-sm font-semibold text-slate-900">{s.title}</legend>
                {s.questions.map((qq) => {
                  const v = parseJson<Record<string, string>>(q?.answers_json, {})[qq.key] || (qq.key === 'occupation' ? c.occupation || '' : qq.key === 'dominance' ? c.hand_dominance || '' : '');
                  return (
                    <label key={qq.key} className="block"><span className="label">{qq.label}{qq.required && <span className="text-red-500"> *</span>}</span>
                      {qq.type === 'textarea' ? <textarea className="input" name={qq.key} rows={3} defaultValue={v} required={qq.required} />
                        : qq.type === 'select' ? <select className="input" name={qq.key} defaultValue={v} required={qq.required}><option value="">Select…</option>{qq.options!.map((o) => <option key={o}>{o}</option>)}</select>
                        : qq.type === 'yesno' ? <select className="input" name={qq.key} defaultValue={v} required={qq.required}><option value="">Select…</option><option>Yes</option><option>No</option></select>
                        : qq.type === 'scale' ? <select className="input" name={qq.key} defaultValue={v} required={qq.required}><option value="">Select…</option>{Array.from({ length: 11 }, (_, i) => <option key={i}>{i}</option>)}</select>
                        : <input className="input" name={qq.key} defaultValue={v} required={qq.required} />}
                    </label>
                  );
                })}
              </fieldset>
            ))}
            <SubmitButton className="btn-primary w-full">{q ? 'Update answers' : 'Submit answers'}</SubmitButton>
          </form>
        </div>
      )}

      {step === 'booking' && (
        <div className="card-pad">
          <h2 className="mb-1">Your appointment</h2>
          {!consent ? <p className="text-sm text-slate-600">Please <Link href={`${base}?step=consent`} className="link">sign the consent form</Link> before booking.</p> : <>
            {appt && appt.status === 'booked' && (
              <div className="mb-5 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm">
                <div className="font-semibold text-emerald-900">Booked: {fmtDateTime(appt.start_at)}</div>
                <div>{appt.venue_name}, {appt.venue_address} {appt.venue_postcode}</div>
                <div>Doctor: {appt.doctor_name}</div>
                <div className="mt-2 text-xs text-emerald-800">Please bring photo ID (passport or driving licence) and arrive 10 minutes early.</div>
                {hoursUntil(appt.start_at) > cutoff ? (
                  <form action={cancelAction} className="mt-3"><input type="hidden" name="token" value={token} /><SubmitButton className="btn btn-sm" confirm="Cancel this appointment? You will need to choose a new one.">Cancel appointment</SubmitButton></form>
                ) : <div className="mt-2 text-xs">To change an appointment less than {cutoff} hours away, please call Medicolex.</div>}
              </div>
            )}
            {(!appt || appt.status !== 'booked' || hoursUntil(appt.start_at) > cutoff) && <SlotPicker token={token} caseId={c.id} rebook={!!appt && appt.status === 'booked'} />}
          </>}
        </div>
      )}

      {step === 'summary' && (
        <div className="card-pad text-sm">
          <h2 className="mb-2">All done – thank you</h2>
          {appt && <p>Your appointment is on <strong>{fmtDateTime(appt.start_at)}</strong> at {appt.venue_name}, {appt.venue_address} {appt.venue_postcode}. We will send reminders 3 days and 1 day before.</p>}
          <p className="mt-2">You can come back to this page using the same link to change your answers or your booking.</p>
        </div>
      )}
      <p className="mt-6 text-center text-xs text-slate-400">Case reference {c.reference} · Examination for claim dated {fmtDate(c.incident_date)}</p>
    </Frame>
  );
}

function SlotPicker({ token, caseId, rebook }: { token: string; caseId: number; rebook: boolean }) {
  const slots = openSlotsForCase(caseId);
  if (!slots.length) return <p className="text-sm text-slate-600">There are no appointments available online at the moment. Please call Medicolex on {getSetting('support_phone')} and we will book one for you.</p>;
  const byDate: Record<string, typeof slots> = {};
  for (const s of slots) (byDate[s.start_at.slice(0, 10)] ||= []).push(s);
  return (
    <form action={bookAction} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <p className="text-sm text-slate-600">{rebook ? 'Choose a new time to move your appointment:' : 'Choose a time that suits you:'}</p>
      <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
        {Object.entries(byDate).map(([date, list]) => (
          <div key={date}>
            <div className="mb-1 text-sm font-semibold">{fmtDate(date)} · {list[0].venue_name}</div>
            <div className="flex flex-wrap gap-2">
              {list.map((s) => (
                <label key={s.id} className="cursor-pointer">
                  <input type="radio" name="slot_id" value={s.id} required className="peer sr-only" />
                  <span className="inline-block rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:text-white">{s.start_at.slice(11, 16)}{list.some((x) => x.venue_id !== s.venue_id) ? ` · ${s.venue_name}` : ''}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <SubmitButton className="btn-primary w-full">{rebook ? 'Move my appointment' : 'Book this appointment'}</SubmitButton>
    </form>
  );
}
