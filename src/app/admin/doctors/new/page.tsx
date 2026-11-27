import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Card, Field, Flash } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { inviteDoctorAction } from '@/lib/admin-actions';

export default async function NewDoctor({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const specs = all<{ id: number; name: string }>('SELECT id, name FROM specialties ORDER BY id');
  const venues = all<{ id: number; name: string }>('SELECT id, name FROM venues WHERE active = 1');
  return (
    <div className="max-w-2xl">
      <PageHeader title="Invite a doctor" back={{ href: '/admin/doctors', label: 'Doctors' }} />
      <Flash sp={sp} />
      <Card>
        <form action={inviteDoctorAction} className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" name="title" placeholder="Mr / Ms / Dr" /><Field label="Full name" name="name" required />
          <Field label="Email" name="email" type="email" required /><Field label="Mobile" name="phone" />
          <Field label="GMC number" name="gmc_number" required /><Field label="Qualifications" name="qualifications" />
          <Field label="Indemnity expiry" name="indemnity_expiry" type="date" />
          <fieldset className="sm:col-span-2"><span className="label">Specialties</span><div className="flex flex-wrap gap-4">{specs.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="specialties" value={s.id} /> {s.name}</label>)}</div></fieldset>
          <fieldset className="sm:col-span-2"><span className="label">Venues</span><div className="flex flex-wrap gap-4">{venues.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="venues" value={s.id} /> {s.name}</label>)}</div></fieldset>
          <div className="sm:col-span-2"><SubmitButton>Send invitation</SubmitButton></div>
        </form>
      </Card>
    </div>
  );
}
