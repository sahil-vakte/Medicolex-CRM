import { appPath } from '@/lib/app-path';
import { all, get } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { PageHeader, Card, Flash, Field, TextArea, KV, Badge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import SignaturePad from '@/components/SignaturePad';
import { fmtDate, todayLocal, addDays } from '@/lib/util';
import { updateProfileAction, saveSignatureAction, uploadDoctorDocAction } from '@/lib/doctor-actions';

export default async function DoctorProfile({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireDoctor();
  const sp = await searchParams;
  const d = get<any>('SELECT * FROM doctors WHERE user_id = ?', [u.id]) || {};
  const specs = all<{ name: string }>('SELECT s.name FROM specialties s JOIN doctor_specialties ds ON ds.specialty_id = s.id WHERE ds.doctor_id = ?', [u.id]);
  const venues = all<{ name: string }>('SELECT v.name FROM venues v JOIN doctor_venues dv ON dv.venue_id = v.id WHERE dv.doctor_id = ?', [u.id]);
  const docs = all<{ id: number; doc_type: string; label: string; file_id: string; expiry_date: string | null; created_at: string }>('SELECT * FROM doctor_documents WHERE doctor_id = ? ORDER BY id DESC', [u.id]);
  const today = todayLocal();
  return (
    <>
      <PageHeader title="Profile and documents" />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Registration">
          <KV rows={[['Name', `${d.title || ''} ${u.name}`], ['GMC number', d.gmc_number], ['Specialties', specs.map((s) => s.name).join(', ')], ['Venues', venues.map((v) => v.name).join(', ')], ['Indemnity', d.indemnity_expiry ? `${d.indemnity_provider || ''} – expires ${fmtDate(d.indemnity_expiry)}` : 'Not recorded']]} />
          <p className="hint mt-3">Contact Medicolex to change your GMC number, specialties, venues or fees.</p>
        </Card>
        <Card title="Signature">
          {d.signature_file_id && <img src={appPath(`/api/files/${d.signature_file_id}?inline=1`)} alt="Stored signature" className="mb-3 h-20 rounded border border-slate-200 bg-white p-1" />}
          <form action={saveSignatureAction} className="space-y-2"><SignaturePad height={120} /><SubmitButton className="btn">Save new signature</SubmitButton></form>
        </Card>
        <Card title="Details">
          <form action={updateProfileAction} className="space-y-3">
            <Field label="Mobile" name="phone" defaultValue={u.phone} />
            <Field label="Qualifications" name="qualifications" defaultValue={d.qualifications} />
            <Field label="Medico-legal training" name="ml_training" defaultValue={d.ml_training} />
            <TextArea label="Short biography (used in reports)" name="bio" defaultValue={d.bio} />
            <div className="grid grid-cols-3 gap-3"><Field label="Bank" name="bank_name" defaultValue={d.bank_name} /><Field label="Sort code" name="bank_sort_code" defaultValue={d.bank_sort_code} /><Field label="Account" name="bank_account" defaultValue={d.bank_account} /></div>
            <SubmitButton>Save details</SubmitButton>
          </form>
        </Card>
        <Card title="Documents (indemnity, GMC, CV, training)">
          <ul className="mb-4 divide-y divide-slate-100 text-sm">
            {docs.map((x) => (
              <li key={x.id} id={`doc-${x.id}-${x.expiry_date}`} className="flex items-center justify-between py-2">
                <span>{x.label} <span className="text-xs text-slate-500">({x.doc_type})</span> {x.expiry_date && (x.expiry_date < today ? <Badge tone="red">Expired {fmtDate(x.expiry_date)}</Badge> : x.expiry_date <= addDays(today, 30) ? <Badge tone="amber">Expires {fmtDate(x.expiry_date)}</Badge> : <Badge tone="green">Valid to {fmtDate(x.expiry_date)}</Badge>)}</span>
                <a className="btn btn-sm" href={appPath(`/api/files/${x.file_id}?inline=1`)} target="_blank">View</a>
              </li>
            ))}
          </ul>
          <form action={uploadDoctorDocAction} className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Type</span><select name="doc_type" className="input"><option value="indemnity">Indemnity certificate</option><option value="gmc">GMC certificate</option><option value="cv">CV</option><option value="training">Training certificate</option><option value="other">Other</option></select></label>
            <Field label="Label / provider" name="label" />
            <Field label="Expiry date" name="expiry" type="date" />
            <label className="block"><span className="label">File</span><input type="file" name="file" className="input" required /></label>
            <div className="sm:col-span-2"><SubmitButton>Upload document</SubmitButton></div>
          </form>
        </Card>
      </div>
    </>
  );
}
