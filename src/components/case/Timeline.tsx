import { all } from '@/lib/db';
import { fmtUtc } from '@/lib/util';
import { Empty } from '../ui';

export default function Timeline({ caseId, solicitorView = false }: { caseId: number; solicitorView?: boolean }) {
  const ev = all<{ id: number; type: string; message: string; actor: string | null; user_name: string | null; created_at: string; visible_to_solicitor: number }>(
    `SELECT e.*, u.name AS user_name FROM case_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.case_id = ? ${solicitorView ? 'AND e.visible_to_solicitor = 1' : ''} ORDER BY e.id DESC`, [caseId]);
  if (!ev.length) return <Empty>No activity yet.</Empty>;
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5">
      {ev.map((e) => (
        <li key={e.id} className="relative">
          <span className={`absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full ${e.visible_to_solicitor ? 'bg-brand-500' : 'bg-slate-300'}`} />
          <div className="text-sm text-slate-800">{e.message}</div>
          <div className="text-xs text-slate-400">{fmtUtc(e.created_at)}{(e.user_name || e.actor) && !solicitorView ? ` · ${e.user_name || e.actor}` : ''}{!e.visible_to_solicitor && !solicitorView ? ' · internal' : ''}</div>
        </li>
      ))}
    </ol>
  );
}
