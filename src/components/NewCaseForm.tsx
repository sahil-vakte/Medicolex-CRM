'use client';
import { useActionState, useMemo, useState } from 'react';

type Opt = { id: number; name: string; code?: string; specialty_id?: number };
export type NewCaseProps = {
  action: (prev: any, fd: FormData) => Promise<{ error?: string; duplicate?: boolean } | undefined>;
  specialties: Opt[]; reportTypes: Opt[]; prices: Record<string, number>; claimTypes: string[]; whiplashTypes: string[]; incidentTypes: string[];
  firms?: { id: number; name: string; users: { id: number; name: string }[] }[];
  vatRate: number;
};

const gbp = (p: number) => (p / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });

export default function NewCaseForm(p: NewCaseProps) {
  const [state, formAction, pending] = useActionState(p.action, undefined);
  const [spec, setSpec] = useState<string>('');
  const [rt, setRt] = useState<string>('');
  const [turn, setTurn] = useState('standard');
  const [claim, setClaim] = useState('');
  const [firm, setFirm] = useState<string>(p.firms?.[0]?.id ? String(p.firms[0].id) : '');
  const types = p.reportTypes.filter((r) => String(r.specialty_id) === spec);
  const price = useMemo(() => {
    if (!spec || !rt) return null;
    const key = (k: string) => (firm ? p.prices[`${firm}:${k}`] ?? p.prices[k] : p.prices[k]) || 0;
    const base = key(`${spec}:${rt}`);
    const urgent = turn === 'urgent' ? key(`${spec}:urgent`) : 0;
    return { base, urgent, total: base + urgent };
  }, [spec, rt, turn, firm, p.prices]);
  const whiplash = p.whiplashTypes.includes(claim);
  const specCode = p.specialties.find((s) => String(s.id) === spec)?.code;

  return (
    <form action={formAction} className="space-y-6">
      {state?.error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{state.error}</div>}
      <section className="card-pad space-y-4">
        <h2>1. Specialty</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {p.specialties.map((s) => (
            <label key={s.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 ${spec === String(s.id) ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
              <input type="radio" name="specialty_id" value={s.id} required checked={spec === String(s.id)} onChange={() => { setSpec(String(s.id)); setRt(''); }} />
              <div><div className="font-semibold">{s.name}</div><div className="text-xs text-slate-500">{s.code === 'HW' ? 'Fractures, ligament, tendon and nerve injuries of the hand and wrist' : 'Rotator cuff, dislocation, fractures and elbow injuries'}</div></div>
            </label>
          ))}
        </div>
      </section>

      {spec && <>
        {p.firms && (
          <section className="card-pad grid gap-4 sm:grid-cols-2">
            <h2 className="sm:col-span-2">Instructing firm (admin entry)</h2>
            <label className="block"><span className="label">Firm</span>
              <select className="input" name="firm_id" value={firm} onChange={(e) => setFirm(e.target.value)} required>{p.firms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <label className="block"><span className="label">Fee-earner</span>
              <select className="input" name="fee_earner_id" required>{p.firms.find((f) => String(f.id) === firm)?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          </section>
        )}
        <section className="card-pad grid gap-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2">2. Claimant</h2>
          <L label="First name" name="first_name" required /><L label="Last name" name="last_name" required />
          <L label="Date of birth" name="dob" type="date" required /><L label="NHS number (optional)" name="nhs_number" />
          <L label="Address" name="address" required /><L label="Postcode" name="postcode" required />
          <L label="Mobile phone" name="phone" required hint="Used to send the booking link by text." /><L label="Email" name="email" type="email" required hint="Used to send the secure booking link." />
          <label className="block"><span className="label">Hand dominance<span className="text-red-500"> *</span></span>
            <select className="input" name="hand_dominance" required><option value="">Select…</option><option>Right</option><option>Left</option><option>Both</option></select></label>
          <L label="Occupation" name="occupation" />
        </section>
        <section className="card-pad grid gap-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2">3. Incident and claim</h2>
          <L label="Your reference" name="solicitor_ref" required />
          <L label="Date of incident" name="incident_date" type="date" required />
          <label className="block"><span className="label">Claim type<span className="text-red-500"> *</span></span>
            <select className="input" name="claim_type" required value={claim} onChange={(e) => setClaim(e.target.value)}>
              <option value="">Select…</option>{[...p.claimTypes, ...p.whiplashTypes].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="block"><span className="label">Incident type<span className="text-red-500"> *</span></span>
            <select className="input" name="incident_type" required><option value="">Select…</option>{p.incidentTypes.map((c) => <option key={c}>{c}</option>)}</select></label>
          {whiplash && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 sm:col-span-2">Whiplash road traffic accident claims in England and Wales must be instructed through the MedCo portal. Medicolex cannot accept this instruction.</div>}
          <label className="block"><span className="label">Injured side<span className="text-red-500"> *</span></span>
            <select className="input" name="injured_side" required><option value="">Select…</option><option>Right</option><option>Left</option><option>Both</option></select></label>
          <div />
          <label className="block sm:col-span-2"><span className="label">Injury description<span className="text-red-500"> *</span></span>
            <textarea className="input" name="injury_description" rows={4} required placeholder={specCode === 'HW' ? 'e.g. Right hand caught in machinery causing a wrist fracture and finger numbness.' : 'e.g. Fell onto outstretched arm, injuring the right shoulder.'} /></label>
        </section>
        <section className="card-pad grid gap-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2">4. Report</h2>
          <label className="block"><span className="label">Report type<span className="text-red-500"> *</span></span>
            <select className="input" name="report_type_id" required value={rt} onChange={(e) => setRt(e.target.value)}><option value="">Select…</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <fieldset><span className="label">Turnaround</span>
            <div className="flex gap-4 pt-2 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="turnaround" value="standard" checked={turn === 'standard'} onChange={() => setTurn('standard')} /> Standard (appointment within 6 weeks)</label>
              <label className="flex items-center gap-2"><input type="radio" name="turnaround" value="urgent" checked={turn === 'urgent'} onChange={() => setTurn('urgent')} /> Urgent (within 2 weeks)</label>
            </div></fieldset>
          <label className="block sm:col-span-2"><span className="label">Special requirements (access, interpreter, chaperone)</span><textarea className="input" name="special_requirements" rows={2} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="interpreter_needed" /> Interpreter needed</label>
          <L label="Interpreter language" name="interpreter_language" />
        </section>
        <section className="card-pad space-y-4">
          <h2>5. Documents</h2>
          <F label="Letter of instruction" name="doc_instruction" required />
          <F label="Medical records (hospital)" name="doc_medical_records" />
          <F label="GP notes" name="doc_gp_notes" />
          <F label="Imaging (reports or DICOM exports)" name="doc_imaging" />
          <F label="Witness statements" name="doc_witness" />
          {specCode === 'HW' && <F label="Nerve conduction study results" name="doc_ncs" />}
          <p className="hint">PDF, Word, images and DICOM exports up to 500 MB per file. Every file is virus-scanned.</p>
        </section>
        <section className="card-pad flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm text-slate-500">Price for this instruction (excluding VAT)</div>
            {price ? <div className="text-2xl font-semibold">{gbp(price.total)} {price.urgent > 0 && <span className="text-sm font-normal text-slate-500">incl. urgent surcharge {gbp(price.urgent)}</span>}</div> : <div className="text-slate-400">Choose a report type</div>}
            {price && <div className="text-xs text-slate-500">VAT at {p.vatRate}% added on invoice. Extras such as did-not-attend fees and Part 35 questions are charged separately.</div>}
          </div>
          <div className="flex flex-col items-end gap-2">
            {state?.duplicate && <label className="flex items-center gap-2 text-sm text-amber-800"><input type="checkbox" name="confirm_duplicate" /> I confirm this is not a duplicate</label>}
            <button className="btn-primary" disabled={pending || whiplash}>{pending ? 'Submitting…' : 'Submit instruction'}</button>
          </div>
        </section>
      </>}
    </form>
  );
}

function L({ label, name, type = 'text', required, hint }: { label: string; name: string; type?: string; required?: boolean; hint?: string }) {
  return <label className="block"><span className="label">{label}{required && <span className="text-red-500"> *</span>}</span><input className="input" name={name} type={type} required={required} />{hint && <span className="hint block">{hint}</span>}</label>;
}
function F({ label, name, required }: { label: string; name: string; required?: boolean }) {
  return <label className="block"><span className="label">{label}{required && <span className="text-red-500"> *</span>}</span><input className="input" type="file" name={name} multiple required={required} accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.tif,.tiff,.dcm,.zip" /></label>;
}
