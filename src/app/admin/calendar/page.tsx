import Link from 'next/link';
import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Card, Flash, Empty } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { adminAddSessionAction, adminToggleSlotAction } from '@/lib/admin-actions';
import { addDays, fmtDate, todayLocal } from '@/lib/util';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const start = sp.week || (() => { const t = todayLocal(); const wd = new Date(t + 'T12:00:00Z').getUTCDay(); return addDays(t, wd === 0 ? -6 : 1 - wd); })();
  const end = addDays(start, 6);
  const where = ['substr(s.start_at,1,10) BETWEEN ? AND ?']; const p: unknown[] = [start, end];
  if (sp.doctor) { where.push('s.doctor_id = ?'); p.push(Number(sp.doctor)); }
  if (sp.venue) { where.push('s.venue_id = ?'); p.push(Number(sp.venue)); }
  if (sp.specialty) { where.push('EXISTS (SELECT 1 FROM doctor_specialties ds WHERE ds.doctor_id = s.doctor_id AND ds.specialty_id = ?)'); p.push(Number(sp.specialty)); }
  const slots = all<{ id: number; start_at: string; status: string; doctor: string; doctor_id: number; venue: string; case_id: number | null; reference: string | null }>(`
    SELECT s.*, u.name AS doctor, v.name AS venue, a.case_id, c.reference FROM slots s JOIN users u ON u.id = s.doctor_id JOIN venues v ON v.id = s.venue_id
    LEFT JOIN appointments a ON a.slot_id = s.id AND a.status IN ('booked','attended','dna') LEFT JOIN cases c ON c.id = a.case_id
    WHERE ${where.join(' AND ')} ORDER BY s.start_at`, p);
  const doctors = all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE role = 'doctor' AND status = 'active' ORDER BY name`);
  const venues = all<{ id: number; name: string }>('SELECT id, name FROM venues WHERE active = 1');
  const specs = all<{ id: number; name: string }>('SELECT id, name FROM specialties WHERE active = 1');
  const qs = (w: string) => `/admin/calendar?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k]) => !['ok', 'err'].includes(k))), week: w }).toString()}`;
  const back = qs(start);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <>
      <PageHeader title="Calendar and availability" subtitle="View by doctor, venue, specialty or across all venues. Click an open slot to block it." />
      <Flash sp={sp} />
      <form className="mb-4 flex flex-wrap gap-2">
        <input type="hidden" name="week" value={start} />
        <select name="doctor" defaultValue={sp.doctor || ''} className="input max-w-[200px]"><option value="">All doctors</option>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select name="venue" defaultValue={sp.venue || ''} className="input max-w-[220px]"><option value="">All venues</option>{venues.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select name="specialty" defaultValue={sp.specialty || ''} className="input max-w-[200px]"><option value="">All specialties</option>{specs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <button className="btn">Show</button>
        <div className="ml-auto flex gap-2"><Link className="btn" href={qs(addDays(start, -7))}>← Previous week</Link><Link className="btn" href={qs(addDays(start, 7))}>Next week →</Link></div>
      </form>
      <div className="mb-6 grid gap-3 lg:grid-cols-7">
        {days.map((d) => {
          const list = slots.filter((s) => s.start_at.startsWith(d));
          return (
            <div key={d} className="card min-h-[140px] p-2">
              <div className="mb-2 text-xs font-semibold text-slate-600">{DAYS[new Date(d + 'T12:00:00Z').getUTCDay()]} {fmtDate(d)}</div>
              {!list.length && <div className="text-xs text-slate-300">—</div>}
              <div className="space-y-1">
                {list.map((s) => s.status === 'booked' && s.case_id ? (
                  <Link key={s.id} href={`/admin/cases/${s.case_id}`} className="block rounded border border-brand-300 bg-brand-50 px-1.5 py-1 text-[11px] text-brand-900 no-underline"><b>{s.start_at.slice(11, 16)}</b> {s.reference}<div className="truncate text-[10px] text-brand-700">{s.doctor} · {s.venue.split(' –')[0]}</div></Link>
                ) : (
                  <form key={s.id} action={adminToggleSlotAction}><input type="hidden" name="slot_id" value={s.id} /><input type="hidden" name="back" value={back} />
                    <button className={`w-full rounded border px-1.5 py-1 text-left text-[11px] ${s.status === 'open' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-slate-100 text-slate-400 line-through'}`}><b>{s.start_at.slice(11, 16)}</b> {s.status}<div className="truncate text-[10px]">{s.doctor} · {s.venue.split(' –')[0]}</div></button></form>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Card title="Add a session on a doctor's behalf">
        <form action={adminAddSessionAction} className="grid gap-3 sm:grid-cols-6 sm:items-end">
          <input type="hidden" name="back" value={back} />
          <label className="block"><span className="label">Doctor</span><select name="doctor_id" className="input" required>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label className="block sm:col-span-2"><span className="label">Venue</span><select name="venue_id" className="input" required>{venues.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label className="block"><span className="label">Date</span><input type="date" name="date" className="input" required /></label>
          <label className="block"><span className="label">Start</span><input type="time" name="start" defaultValue="09:00" className="input" /></label>
          <label className="block"><span className="label">End</span><input type="time" name="end" defaultValue="13:00" className="input" /></label>
          <div><SubmitButton>Add session</SubmitButton></div>
        </form>
        {!slots.length && <div className="mt-4"><Empty>No slots this week for the selected filters.</Empty></div>}
      </Card>
    </>
  );
}
