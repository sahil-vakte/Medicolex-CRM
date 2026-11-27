import Link from 'next/link';
import React from 'react';
import Icon from './Icon';

export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="page-heading">
      {back && <Link href={back.href} className="mb-2 inline-block text-sm text-slate-500 hover:text-slate-700">← {back.label}</Link>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1>{title}</h1>
          {subtitle && <div className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ title, children, actions, className = '', pad = true }: { title?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <h2 className="text-base">{title}</h2>
          {actions}
        </div>
      )}
      <div className={pad ? 'p-5 sm:p-6' : ''}>{children}</div>
    </section>
  );
}

const TONES: Record<string, string> = {
  grey: 'bg-slate-100 text-slate-700', blue: 'bg-blue-50 text-blue-700', green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-800', red: 'bg-red-50 text-red-700', brand: 'bg-brand-50 text-brand-800', purple: 'bg-violet-50 text-violet-700',
};
export function Badge({ children, tone = 'grey' }: { children: React.ReactNode; tone?: keyof typeof TONES | string }) {
  return <span className={`chip ${TONES[tone] || TONES.grey}`}>{children}</span>;
}

const STATUS_TONE: Record<string, string> = {
  awaiting_allocation: 'amber', offered: 'amber', awaiting_booking: 'blue', booked: 'blue', attended: 'purple', dna: 'red', drafting: 'purple',
  in_qa: 'purple', awaiting_signature: 'purple', signed: 'brand', invoiced: 'green', post_report: 'amber', closed: 'green', on_hold: 'red', cancelled: 'grey',
  issued: 'blue', part_paid: 'amber', paid: 'green', void: 'grey', pending: 'amber', accepted: 'green', declined: 'red', expired: 'grey',
  approved: 'green', suspended: 'red', returned: 'red', released: 'green', submitted: 'amber', with_doctor: 'purple', answered: 'blue', rejected: 'grey',
  active: 'green', invited: 'amber', disabled: 'grey', transcribed: 'green', transcribing: 'amber', uploaded: 'blue', failed: 'red', deleted: 'grey',
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONE[status] || 'grey'}>{label || status.replace(/_/g, ' ')}</Badge>;
}

export function Stat({ label, value, sub, href, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; href?: string; tone?: 'red' | 'amber' | 'green' }) {
  const color = tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-600' : tone === 'green' ? 'text-emerald-600' : 'text-brand-900';
  const inner = (
    <div className="stat-card" data-tone={tone}>
      <div className="flex items-start justify-between gap-3"><div className="text-sm font-semibold leading-5 text-slate-500">{label}</div>{href && <Icon name="chevron" className="h-4 w-4 shrink-0 text-slate-400" />}</div>
      <div className={`stat-value ${color}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full rounded-2xl no-underline">{inner}</Link> : inner;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-10 text-center text-sm leading-6 text-slate-500">{children}</div>;
}

export function Flash({ sp }: { sp?: Record<string, string | string[] | undefined> }) {
  const ok = sp?.ok as string | undefined;
  const err = sp?.err as string | undefined;
  const code = sp?.devcode as string | undefined;
  return (
    <>
      {ok && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{ok}</div>}
      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{err}</div>}
      {code && <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Development mode: {code}</div>}
    </>
  );
}

export function Tabs({ tabs, active, base }: { tabs: { key: string; label: string; count?: number }[]; active: string; base: string }) {
  return (
    <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5">
      {tabs.map((t) => (
        <Link key={t.key} aria-current={active === t.key ? 'page' : undefined} href={`${base}${base.includes('?') ? '&' : '?'}tab=${t.key}`}
          className={`rounded-lg px-4 py-2.5 text-sm no-underline ${active === t.key ? 'bg-brand-900 font-bold text-white shadow-sm' : 'font-medium text-slate-500 hover:bg-brand-50 hover:text-brand-900'}`}>
          {t.label}{t.count ? <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{t.count}</span> : null}
        </Link>
      ))}
    </div>
  );
}

export function Field({ label, name, type = 'text', defaultValue, required, hint, placeholder, ...rest }: { label: string; name: string; type?: string; defaultValue?: string | number | null; required?: boolean; hint?: string; placeholder?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'defaultValue'>) {
  return (
    <label className="block">
      <span className="label">{label}{required && <span className="text-red-500"> *</span>}</span>
      <input className="input" type={type} name={name} defaultValue={defaultValue ?? undefined} required={required} placeholder={placeholder} {...rest} />
      {hint && <span className="hint block">{hint}</span>}
    </label>
  );
}
export function TextArea({ label, name, defaultValue, required, rows = 4, hint, placeholder }: { label: string; name: string; defaultValue?: string | null; required?: boolean; rows?: number; hint?: string; placeholder?: string }) {
  return (
    <label className="block">
      <span className="label">{label}{required && <span className="text-red-500"> *</span>}</span>
      <textarea className="input" name={name} rows={rows} defaultValue={defaultValue ?? undefined} required={required} placeholder={placeholder} />
      {hint && <span className="hint block">{hint}</span>}
    </label>
  );
}
export function Select({ label, name, options, defaultValue, required, hint, placeholder }: { label: string; name: string; options: (string | { value: string | number; label: string })[]; defaultValue?: string | number | null; required?: boolean; hint?: string; placeholder?: string }) {
  return (
    <label className="block">
      <span className="label">{label}{required && <span className="text-red-500"> *</span>}</span>
      <select className="input" name={name} defaultValue={defaultValue != null ? String(defaultValue) : ''} required={required}>
        <option value="">{placeholder || 'Select…'}</option>
        {options.map((o) => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {hint && <span className="hint block">{hint}</span>}
    </label>
  );
}

export function KV({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{k}</dt>
          <dd className="mt-0.5 text-sm text-slate-800">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pager({ page, pages, base }: { page: number; pages: number; base: string }) {
  if (pages <= 1) return null;
  const join = base.includes('?') ? '&' : '?';
  return (
    <div className="mt-4 flex items-center justify-end gap-2 text-sm">
      {page > 1 && <Link className="btn btn-sm" href={`${base}${join}page=${page - 1}`}>Previous</Link>}
      <span className="text-slate-500">Page {page} of {pages}</span>
      {page < pages && <Link className="btn btn-sm" href={`${base}${join}page=${page + 1}`}>Next</Link>}
    </div>
  );
}
