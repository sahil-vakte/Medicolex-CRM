import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Card, Field, Flash, StatusBadge, Badge, TextArea } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import * as A from '@/lib/admin-actions';
import { addDays, fmtDate, todayLocal } from '@/lib/util';

const ITEMS = [['report', 'Report'], ['part35', 'Part 35 answers'], ['addendum', 'Addendum'], ['reexam', 'Re-examination'], ['dna', 'DNA (attended clinic)']];

export default async function DoctorDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const u = get<{ id: number; name: string; email: string; phone: string; status: string }>(`SELECT * FROM users WHERE id = ? AND role = 'doctor'`, [Number(id)]);
  if (!u) notFound();
  const d = get<any>('SELECT * FROM doctors WHERE user_id = ?', [u.id]) || {};
  const specs = all<{ id: number; name: string; on: number }>('SELECT s.id, s.name, EXISTS (SELECT 1 FROM doctor_specialties ds WHERE ds.doctor_id = ? AND ds.specialty_id = s.id) AS on_ FROM specialties s', [u.id]).map((x: any) => ({ ...x, on: x.on_ }));
  const venues = all<any>('SELECT v.id, v.name, EXISTS (SELECT 1 FROM doctor_venues dv WHERE dv.doctor_id = ? AND dv.venue_id = v.id) AS on_ FROM venues v', [u.id]);
  const rates = all<{ specialty_id: number; item: string; amount_pence: number }>('SELECT * FROM doctor_fee_rates WHERE doctor_id = ?', [u.id]);
  const docs = all<{ id: number; doc_type: string; label: string; file_id: string; expiry_date: string | null }>('SELECT * FROM doctor_documents WHERE doctor_id = ? ORDER BY id DESC', [u.id]);
  const today = todayLocal();
  const back = `/admin/doctors/${u.id}`;
  return (
    <>
      <PageHeader back={{ href: '/admin/doctors', label: 'Doctors' }} title={`${d.title || ''} ${u.name}`} subtitle={u.email} actions={<><StatusBadge status={u.status} /><Link className="btn" href={`/admin/cases?doctor=${u.id}`}>Cases</Link><Link className="btn" href={`/admin/calendar?doctor=${u.id}`}>Calendar</Link>
        {u.status !== 'invited' && <form action={A.userStatusAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="status" value={u.status === 'active' ? 'disabled' : 'active'} /><SubmitButton className="btn">{u.status === 'active' ? 'Deactivate' : 'Activate'}</SubmitButton></form>}</>} />
      <Flash sp={sp} />
      <form action={A.updateDoctorAction} className="grid gap-6 lg:grid-cols-2">
        <input type="hidden" name="doctor_id" value={u.id} />
        <Card title="Profile">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title" name="title" defaultValue={d.title} /><Field label="Name" name="name" defaultValue={u.name} />
            <Field label="Mobile" name="phone" defaultValue={u.phone} /><Field label="GMC number" name="gmc_number" defaultValue={d.gmc_number} />
            <Field label="Qualifications" name="qualifications" defaultValue={d.qualifications} /><Field label="Medico-legal training" name="ml_training" defaultValue={d.ml_training} />
            <Field label="Indemnity provider" name="indemnity_provider" defaultValue={d.indemnity_provider} /><Field label="Indemnity expiry" name="indemnity_expiry" type="date" defaultValue={d.indemnity_expiry} />
            <Field label="Bank" name="bank_name" defaultValue={d.bank_name} /><Field label="Sort code" name="bank_sort_code" defaultValue={d.bank_sort_code} /><Field label="Account" name="bank_account" defaultValue={d.bank_account} />
          </div>
          <div className="mt-3"><TextArea label="Biography" name="bio" defaultValue={d.bio} /></div>
        </Card>
        <div className="space-y-6">
          <Card title="Specialties and venues">
            <span className="label">Specialties</span>
            <div className="mb-3 flex flex-wrap gap-4">{specs.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="specialties" value={s.id} defaultChecked={!!s.on} /> {s.name}</label>)}</div>
            <span className="label">Venues</span>
            <div className="flex flex-wrap gap-4">{venues.map((v: any) => <label key={v.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="venues" value={v.id} defaultChecked={!!v.on_} /> {v.name}</label>)}</div>
          </Card>
          <Card title="Fee rates paid to the doctor (£)">
            <table className="tbl"><thead><tr><th>Item</th>{specs.filter((s) => s.on).map((s) => <th key={s.id}>{s.name}</th>)}</tr></thead><tbody>
              {ITEMS.map(([k, l]) => <tr key={k}><td>{l}</td>{specs.filter((s) => s.on).map((s) => { const r = rates.find((x) => x.specialty_id === s.id && x.item === k); return <td key={s.id}><input name={`rate_${s.id}_${k}`} defaultValue={r ? (r.amount_pence / 100).toFixed(2) : ''} className="input py-1" /></td>; })}</tr>)}
            </tbody></table>
          </Card>
          <SubmitButton>Save doctor</SubmitButton>
        </div>
      </form>
      <Card title="Documents" className="mt-6">
        <ul className="mb-4 divide-y divide-slate-100 text-sm">{docs.map((x) => (
          <li key={x.id} id={`doc-${x.id}-${x.expiry_date}`} className="flex items-center justify-between py-2"><span>{x.label} <span className="text-xs text-slate-500">({x.doc_type})</span> {x.expiry_date && (x.expiry_date < today ? <Badge tone="red">Expired {fmtDate(x.expiry_date)}</Badge> : x.expiry_date <= addDays(today, 30) ? <Badge tone="amber">Expires {fmtDate(x.expiry_date)}</Badge> : <Badge tone="green">Valid to {fmtDate(x.expiry_date)}</Badge>)}</span><a className="btn btn-sm" href={appPath(`/api/files/${x.file_id}?inline=1`)} target="_blank">View</a></li>
        ))}</ul>
        <form action={A.adminDoctorDocAction} className="grid gap-3 sm:grid-cols-5 sm:items-end">
          <input type="hidden" name="doctor_id" value={u.id} />
          <label className="block"><span className="label">Type</span><select name="doc_type" className="input"><option value="indemnity">Indemnity</option><option value="gmc">GMC</option><option value="cv">CV</option><option value="training">Training</option><option value="other">Other</option></select></label>
          <Field label="Label" name="label" /><Field label="Expiry" name="expiry" type="date" />
          <label className="block"><span className="label">File</span><input type="file" name="file" className="input" required /></label>
          <SubmitButton>Upload</SubmitButton>
        </form>
        {d.signature_file_id && <div className="mt-4"><span className="label">Stored signature</span><img src={appPath(`/api/files/${d.signature_file_id}?inline=1`)} alt="signature" className="h-16 rounded border border-slate-200 bg-white p-1" /></div>}
      </Card>
    </>
  );
}
