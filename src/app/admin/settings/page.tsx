import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { allSettings } from '@/lib/settings';
import { PageHeader, Card, Flash, Tabs, Field, StatusBadge, Badge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import * as A from '@/lib/admin-actions';
import { fmtUtc, money } from '@/lib/util';

const GROUPS: { title: string; keys: [string, string, string?][] }[] = [
  { title: 'Company', keys: [['company_name', 'Trading name'], ['legal_name', 'Legal name'], ['company_number', 'Company number'], ['company_address', 'Address'], ['support_email', 'Support email'], ['support_phone', 'Support phone'], ['sms_sender', 'SMS sender name']] },
  { title: 'Bank and VAT', keys: [['bank_name', 'Bank'], ['bank_account_name', 'Account name'], ['bank_sort_code', 'Sort code'], ['bank_account_number', 'Account number'], ['vat_enabled', 'VAT charged (true/false)'], ['vat_rate', 'VAT rate %'], ['vat_number', 'VAT number'], ['invoice_prefix', 'Invoice prefix'], ['statement_prefix', 'Statement prefix'], ['credit_prefix', 'Credit note prefix']] },
  { title: 'Booking and turnaround', keys: [['standard_booking_weeks', 'Standard booking window (weeks)'], ['urgent_booking_weeks', 'Urgent booking window (weeks)'], ['standard_target_appointment_days', 'Standard: appointment target (days)'], ['standard_target_release_days', 'Standard: report target (days)'], ['urgent_target_appointment_days', 'Urgent: appointment target (days)'], ['urgent_target_release_days', 'Urgent: report target (days)'], ['patient_change_cutoff_hours', 'Patient can change booking up to (hours before)'], ['offer_expiry_hours', 'Doctor offer expires after (hours)'], ['magic_link_days', 'Patient link valid for (days)']] },
  { title: 'Reminders, DNA and chasers', keys: [['reminder_hours', 'Appointment reminders (hours before, comma-separated)'], ['booking_reminder_days', 'Booking reminder every (days)'], ['booking_reminder_max', 'Max booking reminders before telling solicitor'], ['dna_hold_threshold', 'DNAs before case goes on hold'], ['chaser_days', 'Invoice chasers (days relative to due date)'], ['expiry_alert_days', 'Doctor document expiry alert (days before)']] },
  { title: 'Retention', keys: [['retention_case_years', 'Keep case records (years after closure)'], ['retention_recording_days', 'Delete audio recordings (days after report release)']] },
];

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const tab = sp.tab || 'general';
  const s = allSettings();
  const specs = all<{ id: number; code: string; name: string; active: number; slot_minutes: number; buffer_minutes: number; report_template: string; exam_schema: string; questionnaire_schema: string; qa_checklist: string }>('SELECT * FROM specialties ORDER BY id');
  const sel = specs.find((x) => String(x.id) === sp.s) || specs[0];
  const pretty = (j: string) => { try { return JSON.stringify(JSON.parse(j), null, 2); } catch { return j; } };
  return (
    <>
      <PageHeader title="Settings" subtitle="Everything here is configuration, so new specialties, venues and prices need no code changes." />
      <Flash sp={sp} />
      <Tabs base="/admin/settings" active={tab} tabs={[{ key: 'general', label: 'General' }, { key: 'specialties', label: 'Specialties and forms' }, { key: 'pricing', label: 'Report types and prices' }, { key: 'venues', label: 'Venues' }, { key: 'templates', label: 'Message templates' }, { key: 'staff', label: 'Staff and roles' }, { key: 'jobs', label: 'Scheduled jobs' }]} />

      {tab === 'general' && (
        <form action={A.saveSettingsAction} className="space-y-6">
          {GROUPS.map((g) => (
            <Card key={g.title} title={g.title}><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{g.keys.map(([k, l]) => <Field key={k} label={l} name={`set_${k}`} defaultValue={s[k]} />)}</div></Card>
          ))}
          <Card title="Patient consent wording">
            <p className="mb-2 text-sm text-slate-600">One statement per line. The patient must tick each one. Every signed consent keeps the exact wording and version it was signed against.</p>
            <textarea name="set_consent_wording" defaultValue={s.consent_wording} rows={8} className="input" />
            <div className="mt-3 flex items-center gap-4"><Field label="Version" name="set_consent_version" defaultValue={s.consent_version} /><label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="bump_consent" /> Increase the version number (do this whenever you change the wording)</label></div>
          </Card>
          <SubmitButton>Save settings</SubmitButton>
        </form>
      )}

      {tab === 'specialties' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">{specs.map((x) => <Link key={x.id} href={`/admin/settings?tab=specialties&s=${x.id}`} className={`btn btn-sm ${x.id === sel?.id ? 'border-brand-600 text-brand-700' : ''}`}>{x.name} {x.active ? <Badge tone="green">active</Badge> : <Badge>inactive</Badge>}</Link>)}</div>
          {sel && (
            <Card title={`${sel.name} (${sel.code})`}>
              <form action={A.saveSpecialtyAction} className="space-y-4">
                <input type="hidden" name="specialty_id" value={sel.id} />
                <div className="grid gap-3 sm:grid-cols-4"><Field label="Name" name="name" defaultValue={sel.name} /><Field label="Appointment length (min)" name="slot_minutes" type="number" defaultValue={sel.slot_minutes} /><Field label="Buffer (min)" name="buffer_minutes" type="number" defaultValue={sel.buffer_minutes} /><label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={!!sel.active} /> Active (solicitors can instruct)</label></div>
                <p className="text-sm text-slate-600">The four JSON blocks below define the report template (sections, with locked declaration text), examination form, specialty questionnaire section and QA checklist. They are validated when you save.</p>
                <div className="grid gap-4 lg:grid-cols-2">
                  {(['report_template', 'exam_schema', 'questionnaire_schema', 'qa_checklist'] as const).map((k) => (
                    <label key={k} className="block"><span className="label">{k.replace(/_/g, ' ')}</span><textarea name={k} defaultValue={pretty(sel[k])} rows={16} className="input font-mono text-xs" spellCheck={false} /></label>
                  ))}
                </div>
                <SubmitButton>Save specialty</SubmitButton>
              </form>
            </Card>
          )}
          <Card title="Add a specialty">
            <form action={A.addSpecialtyAction} className="flex flex-wrap items-end gap-3"><Field label="Name" name="name" required placeholder="e.g. Knee" /><Field label="Code (2–4 letters)" name="code" required placeholder="KN" /><SubmitButton>Create (inactive)</SubmitButton></form>
          </Card>
        </div>
      )}

      {tab === 'pricing' && (
        <form action={A.savePricesAction} className="space-y-6">
          {specs.map((x) => {
            const rts = all<{ id: number; name: string; active: number }>('SELECT * FROM report_types WHERE specialty_id = ?', [x.id]);
            const items = all<{ id: number; item: string; label: string; amount_pence: number; report_type_id: number | null }>('SELECT * FROM price_items WHERE specialty_id = ? ORDER BY report_type_id IS NULL, id', [x.id]);
            return (
              <Card key={x.id} title={x.name}>
                <table className="tbl"><thead><tr><th>Item</th><th>Active</th><th>Price (£, ex VAT)</th></tr></thead><tbody>
                  {items.map((p) => { const rt = rts.find((r) => r.id === p.report_type_id); return (
                    <tr key={p.id}><td>{rt ? <input name={`rt_${rt.id}`} defaultValue={rt.name} className="input py-1" /> : p.label}</td><td>{rt && <input type="checkbox" name={`rta_${rt.id}`} defaultChecked={!!rt.active} />}</td><td><input name={`price_${p.id}`} defaultValue={(p.amount_pence / 100).toFixed(2)} className="input py-1" /></td></tr>); })}
                </tbody></table>
              </Card>
            );
          })}
          <Card title="Add a report type">
            <div className="grid gap-3 sm:grid-cols-3"><label className="block"><span className="label">Specialty</span><select name="new_rt_specialty" className="input"><option value="">—</option>{specs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><Field label="Name" name="new_rt_name" /><Field label="Price (£)" name="new_rt_price" /></div>
          </Card>
          <SubmitButton>Save report types and prices</SubmitButton>
          <p className="hint">Firm-specific prices are set on each firm's page.</p>
        </form>
      )}

      {tab === 'venues' && (
        <div className="space-y-4">
          {all<{ id: number; name: string; address: string; postcode: string; active: number }>('SELECT * FROM venues').map((v) => (
            <form key={v.id} action={A.saveVenueAction} className="card grid gap-3 p-4 sm:grid-cols-5 sm:items-end">
              <input type="hidden" name="venue_id" value={v.id} /><Field label="Name" name="name" defaultValue={v.name} /><Field label="Address" name="address" defaultValue={v.address} /><Field label="Postcode" name="postcode" defaultValue={v.postcode} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={!!v.active} /> Active</label><SubmitButton className="btn">Save</SubmitButton>
            </form>
          ))}
          <form action={A.saveVenueAction} className="card grid gap-3 p-4 sm:grid-cols-4 sm:items-end"><Field label="New venue name" name="name" required /><Field label="Address" name="address" required /><Field label="Postcode" name="postcode" /><SubmitButton>Add venue</SubmitButton></form>
        </div>
      )}

      {tab === 'templates' && (
        <div className="space-y-4">
          {all<{ id: number; title: string; body: string }>('SELECT * FROM message_templates ORDER BY title').map((t) => (
            <form key={t.id} action={A.saveTemplateAction} className="card space-y-2 p-4"><input type="hidden" name="template_id" value={t.id} /><Field label="Title" name="title" defaultValue={t.title} /><textarea name="body" defaultValue={t.body} className="input" rows={3} />
              <div className="flex gap-2"><SubmitButton className="btn">Save</SubmitButton><SubmitButton className="btn" name="delete" value="1" confirm="Delete this template?">Delete</SubmitButton></div></form>
          ))}
          <form action={A.saveTemplateAction} className="card space-y-2 p-4"><Field label="New template title" name="title" required /><textarea name="body" className="input" rows={3} required /><SubmitButton>Add template</SubmitButton></form>
        </div>
      )}

      {tab === 'staff' && (
        <div className="space-y-6">
          <Card title="Medicolex staff" pad={false}>
            <table className="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
              {all<{ id: number; name: string; email: string; role: string; status: string; last_login_at: string | null }>(`SELECT * FROM users WHERE role IN ('super_admin','case_manager','qa_reviewer','finance') ORDER BY role`).map((x) => (
                <tr key={x.id}><td>{x.name}</td><td>{x.email}</td><td>{x.role.replace('_', ' ')}</td><td><StatusBadge status={x.status} /></td><td className="text-xs">{fmtUtc(x.last_login_at)}</td>
                  <td>{x.id !== u.id && <form action={A.userStatusAction}><input type="hidden" name="user_id" value={x.id} /><input type="hidden" name="status" value={x.status === 'active' ? 'disabled' : 'active'} /><SubmitButton className="btn btn-sm">{x.status === 'active' ? 'Deactivate' : 'Activate'}</SubmitButton></form>}</td></tr>
              ))}
            </tbody></table>
          </Card>
          <Card title="Add staff (internal roles are ready to switch on when you grow the team)">
            <form action={A.addStaffAction} className="grid gap-3 sm:grid-cols-3">
              <Field label="Name" name="name" required /><Field label="Email" name="email" type="email" required /><Field label="Mobile" name="phone" />
              <label className="block"><span className="label">Role</span><select name="role" className="input"><option value="case_manager">Case Manager</option><option value="qa_reviewer">QA Reviewer</option><option value="finance">Finance</option><option value="super_admin">Super Admin</option></select></label>
              <Field label="Password (leave blank to send an invitation)" name="password" type="password" />
              <div className="flex items-end"><SubmitButton>Add staff user</SubmitButton></div>
            </form>
            <p className="hint mt-2">In this release all staff roles use the admin console. Narrower permissions per role can be enabled without a rebuild.</p>
          </Card>
        </div>
      )}

      {tab === 'jobs' && (
        <Card title="Scheduled jobs">
          <p className="mb-3 text-sm text-slate-600">Offer expiry, appointment reminders (72h / 24h), doctor daily lists, booking reminders, turnaround alerts, document expiry alerts, invoice chasers, monthly invoicing and statements, and recording retention. Run every 15 minutes in production with:</p>
          <pre className="mb-4 overflow-x-auto rounded bg-slate-900 p-3 text-xs text-slate-100">*/15 * * * * curl -s "{(process.env.APP_URL || 'http://localhost:3000')}/api/cron?key=YOUR_CRON_SECRET"</pre>
          <p className="mb-4 text-sm">Last run: <b>{s.last_jobs_run ? fmtUtc(s.last_jobs_run) : 'never'}</b></p>
          <form action={A.runJobsAction} className="flex items-center gap-4"><SubmitButton>Run all jobs now</SubmitButton><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="monthly" /> Also run month-end invoicing and doctor statements</label></form>
        </Card>
      )}
      <span className="hidden">{money(0)}</span>
    </>
  );
}
