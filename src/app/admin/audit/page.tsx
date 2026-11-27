import { all } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { PageHeader, Pager } from '@/components/ui';
import { fmtUtc } from '@/lib/util';

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireStaff();
  const sp = await searchParams;
  const where = ['1=1']; const p: unknown[] = [];
  if (sp.q) { where.push('(actor LIKE ? OR action LIKE ? OR entity_id = ? OR details LIKE ?)'); p.push(`%${sp.q}%`, `%${sp.q}%`, sp.q, `%${sp.q}%`); }
  if (sp.entity) { where.push('entity = ?'); p.push(sp.entity); }
  const page = Math.max(1, Number(sp.page) || 1);
  const total = all<{ n: number }>(`SELECT COUNT(*) n FROM audit_log WHERE ${where.join(' AND ')}`, p)[0].n;
  const rows = all<{ id: number; actor: string; action: string; entity: string | null; entity_id: string | null; details: string | null; ip: string | null; created_at: string }>(
    `SELECT * FROM audit_log WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 100 OFFSET ?`, [...p, (page - 1) * 100]);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Append-only. Every sign-in, view, download, edit, signature, release and permission change. Entries cannot be edited or deleted." />
      <form className="mb-4 flex gap-2">
        <input name="q" defaultValue={sp.q} placeholder="Search user, action, ID" className="input max-w-xs" />
        <select name="entity" defaultValue={sp.entity || ''} className="input max-w-[180px]"><option value="">All entities</option>{['case', 'file', 'report', 'invoice', 'user', 'firm', 'recording'].map((e) => <option key={e}>{e}</option>)}</select>
        <button className="btn">Filter</button>
      </form>
      <div className="card overflow-x-auto"><table className="tbl">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>IP</th><th>Details</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap text-xs">{fmtUtc(r.created_at)}</td><td className="text-xs">{r.actor}</td><td className="text-xs font-medium">{r.action}</td><td className="text-xs">{r.entity ? `${r.entity} ${r.entity_id || ''}` : '—'}</td><td className="text-xs">{r.ip || '—'}</td><td className="max-w-xs truncate text-xs text-slate-500" title={r.details || ''}>{r.details}</td></tr>)}</tbody>
      </table></div>
      <Pager page={page} pages={Math.ceil(total / 100)} base={`/admin/audit?${new URLSearchParams(Object.entries(sp).filter(([k]) => k !== 'page')).toString()}`} />
    </>
  );
}
