import { all } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { PageHeader, Card, Flash, Empty, StatusBadge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import { getNum } from '@/lib/settings';
import { fmtDate, todayLocal } from '@/lib/util';
import { addAvailabilityAction, removeSessionAction, toggleSlotAction } from '@/lib/doctor-actions';

export default async function Availability({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireDoctor();
  const sp = await searchParams;
  const venues = all<{ id: number; name: string }>('SELECT v.id, v.name FROM venues v JOIN doctor_venues dv ON dv.venue_id = v.id WHERE dv.doctor_id = ? AND v.active = 1', [u.id]);
  const sessions = all<{ id: number; date: string; start_time: string; end_time: string; venue: string }>(`SELECT s.*, v.name AS venue FROM availability_sessions s JOIN venues v ON v.id = s.venue_id WHERE s.doctor_id = ? AND s.date >= ? ORDER BY s.date, s.start_time`, [u.id, todayLocal()]);
  const slots = all<{ id: number; session_id: number; start_at: string; status: string; reference: string | null }>(`SELECT sl.*, c.reference FROM slots sl LEFT JOIN appointments a ON a.slot_id = sl.id AND a.status IN ('booked','attended') LEFT JOIN cases c ON c.id = a.case_id WHERE sl.doctor_id = ? AND substr(sl.start_at,1,10) >= ? ORDER BY sl.start_at`, [u.id, todayLocal()]);
  return (
    <>
      <PageHeader title="Availability" subtitle={`Publish clinic sessions per venue. Sessions are cut into appointments automatically. Standard cases book up to ${getNum('standard_booking_weeks')} weeks ahead, urgent cases up to ${getNum('urgent_booking_weeks')} weeks.`} />
      <Flash sp={sp} />
      <Card title="Add a clinic session" className="mb-6">
        <form action={addAvailabilityAction} className="grid gap-3 sm:grid-cols-6 sm:items-end">
          <label className="block sm:col-span-2"><span className="label">Venue</span><select name="venue_id" className="input" required>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          <label className="block"><span className="label">Date</span><input type="date" name="date" className="input" required min={todayLocal()} /></label>
          <label className="block"><span className="label">Start</span><input type="time" name="start" defaultValue="09:00" className="input" required /></label>
          <label className="block"><span className="label">End</span><input type="time" name="end" defaultValue="13:00" className="input" required /></label>
          <label className="block"><span className="label">Repeat weekly</span><select name="repeat" className="input">{[1, 2, 3, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n === 1 ? 'Once' : `${n} weeks`}</option>)}</select></label>
          <div className="sm:col-span-6"><SubmitButton>Publish session</SubmitButton></div>
        </form>
      </Card>
      {!sessions.length ? <Empty>No future sessions.</Empty> : (
        <div className="space-y-3">
          {sessions.map((s) => (
            <div key={s.id} className="card p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium">{fmtDate(s.date)} · {s.start_time}–{s.end_time} · {s.venue}</div>
                <form action={removeSessionAction}><input type="hidden" name="session_id" value={s.id} /><SubmitButton className="btn btn-sm" confirm="Remove this session?">Remove session</SubmitButton></form>
              </div>
              <div className="flex flex-wrap gap-2">
                {slots.filter((x) => x.session_id === s.id).map((x) => (
                  <form key={x.id} action={toggleSlotAction}>
                    <input type="hidden" name="slot_id" value={x.id} />
                    <button disabled={x.status === 'booked'} className={`rounded-md border px-2 py-1 text-xs ${x.status === 'booked' ? 'border-brand-300 bg-brand-50 text-brand-800' : x.status === 'blocked' ? 'border-slate-300 bg-slate-100 text-slate-400 line-through' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`} title={x.status === 'booked' ? x.reference || '' : x.status === 'open' ? 'Click to block' : 'Click to reopen'}>
                      {x.start_at.slice(11, 16)} {x.status === 'booked' ? `· ${x.reference}` : ''}
                    </button>
                  </form>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="hint mt-3">Green = open, blue = booked, grey = blocked. Click an open slot to block it.</p>
    </>
  );
}
