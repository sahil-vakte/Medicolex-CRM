import crypto from 'crypto';

export const TZ = 'Europe/London';

/** Current local (Europe/London) date-time as 'YYYY-MM-DDTHH:MM' */
export function nowLocal(): string {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${p.year}-${p.month}-${p.day}T${hour}:${p.minute}`;
}
export function todayLocal(): string { return nowLocal().slice(0, 10); }

/** SQLite-style UTC timestamp */
export function nowUtc(): string { return new Date().toISOString().replace('T', ' ').slice(0, 19); }
export function utcPlus(minutes: number): string { return new Date(Date.now() + minutes * 60000).toISOString().replace('T', ' ').slice(0, 19); }

export function addDays(date: string, days: number): string {
  const d = new Date(date.slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function addMonths(date: string, months: number): string {
  const d = new Date(date.slice(0, 10) + 'T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  const da = Date.parse(a.slice(0, 10) + 'T12:00:00Z');
  const dbb = Date.parse(b.slice(0, 10) + 'T12:00:00Z');
  return Math.round((dbb - da) / 86400000);
}
/** Add minutes to a local 'YYYY-MM-DDTHH:MM' value */
export function addMinutesLocal(dt: string, minutes: number): string {
  const d = new Date(dt + ':00Z');
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return d.toISOString().slice(0, 16);
}
/** Hours from now (local) until a local datetime */
export function hoursUntil(dt: string): number {
  return (Date.parse(dt + ':00Z') - Date.parse(nowLocal() + ':00Z')) / 3600000;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(v?: string | null): string {
  if (!v) return '—';
  const s = v.slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return v;
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}
export function fmtDateTime(v?: string | null): string {
  if (!v) return '—';
  const t = v.replace(' ', 'T').slice(11, 16);
  return `${fmtDate(v)}${t ? ', ' + t : ''}`;
}
/** UTC sqlite timestamp to local display */
export function fmtUtc(v?: string | null): string {
  if (!v) return '—';
  const d = new Date(v.replace(' ', 'T') + 'Z');
  return d.toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function money(pence?: number | null): string {
  const v = (pence || 0) / 100;
  return v.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });
}
export function toPence(v: FormDataEntryValue | null | undefined): number {
  const n = parseFloat(String(v ?? '0').replace(/[£,]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function randomToken(bytes = 32): string { return crypto.randomBytes(bytes).toString('base64url'); }
export function sha256(v: string | Buffer): string { return crypto.createHash('sha256').update(v).digest('hex'); }
export function randomCode(): string { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

export function str(fd: FormData, k: string): string { return String(fd.get(k) ?? '').trim(); }
export function int(fd: FormData, k: string): number { return parseInt(String(fd.get(k) ?? '0'), 10) || 0; }

export function parseJson<T>(v: string | null | undefined, fallback: T): T {
  if (!v) return fallback;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

export function initials(name: string) { return name.replace(/[^A-Za-z\s'-]/g, ' ').split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase(); }

export function age(dob: string, on?: string): number {
  const ref = (on || todayLocal()).slice(0, 10);
  let a = Number(ref.slice(0, 4)) - Number(dob.slice(0, 4));
  if (ref.slice(5) < dob.slice(5, 10)) a--;
  return a;
}
