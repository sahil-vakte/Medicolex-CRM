import { appPath } from '@/lib/app-path';
import { all, get, run } from '@/lib/db';
import { fmtUtc } from '@/lib/util';
import type { User } from '@/lib/auth';
import { Empty } from '../ui';
import SubmitButton from '../SubmitButton';

export default function Messages({ caseId, type, user, send, templates = false }: { caseId: number; type: 'solicitor' | 'doctor'; user: User; send: (fd: FormData) => Promise<void>; templates?: boolean }) {
  const t = get<{ id: number }>('SELECT id FROM threads WHERE case_id = ? AND type = ?', [caseId, type]);
  if (!t) return <Empty>No thread.</Empty>;
  const msgs = all<{ id: number; body: string; sender_id: number | null; name: string | null; role: string | null; file_id: string | null; original_name: string | null; created_at: string }>(
    `SELECT m.*, u.name, u.role, f.original_name FROM messages m LEFT JOIN users u ON u.id = m.sender_id LEFT JOIN files f ON f.id = m.file_id WHERE m.thread_id = ? ORDER BY m.id`, [t.id]);
  const last = msgs.length ? msgs[msgs.length - 1].id : 0;
  run('INSERT INTO thread_reads (thread_id, user_id, last_read_id) VALUES (?,?,?) ON CONFLICT(thread_id, user_id) DO UPDATE SET last_read_id = excluded.last_read_id', [t.id, user.id, last]);
  const tpls = templates ? all<{ id: number; title: string; body: string }>('SELECT * FROM message_templates ORDER BY title') : [];
  const staffSide = (role: string | null) => ['super_admin', 'case_manager', 'qa_reviewer', 'finance'].includes(role || '');
  return (
    <div>
      <p className="mb-3 text-xs text-slate-500">{type === 'solicitor' ? 'Messages between Medicolex and the instructing firm.' : 'Messages between Medicolex and the expert.'} Solicitors and doctors never message each other directly.</p>
      <div className="mb-4 max-h-[480px] space-y-3 overflow-y-auto rounded-md bg-slate-50 p-4">
        {!msgs.length && <div className="text-center text-sm text-slate-400">No messages yet.</div>}
        {msgs.map((m) => {
          const mine = m.sender_id === user.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-lg px-3 py-2 text-sm shadow-sm ${mine ? 'bg-brand-700 text-white' : 'bg-white text-slate-800'}`}>
                <div className={`mb-0.5 text-xs ${mine ? 'text-brand-100' : 'text-slate-500'}`}>{m.name || 'System'}{staffSide(m.role) ? ' (Medicolex)' : ''} · {fmtUtc(m.created_at)}</div>
                <div className="whitespace-pre-wrap">{m.body}</div>
                {m.file_id && <a href={appPath(`/api/files/${m.file_id}`)} className={`mt-1 block text-xs underline ${mine ? 'text-white' : ''}`}>📎 {m.original_name}</a>}
              </div>
            </div>
          );
        })}
      </div>
      <form action={send} className="space-y-2">
        <input type="hidden" name="case_id" value={caseId} />
        <input type="hidden" name="thread" value={type} />
        {tpls.length > 0 && (
          <details className="text-sm"><summary className="cursor-pointer text-brand-700">Insert a template</summary>
            <div className="mt-2 space-y-1">{tpls.map((tp) => <div key={tp.id} className="rounded border border-slate-200 bg-white p-2"><div className="text-xs font-semibold">{tp.title}</div><div className="text-xs text-slate-600">{tp.body}</div></div>)}</div>
            <p className="hint">Copy the text into your message.</p>
          </details>
        )}
        <textarea name="body" className="input" rows={3} required placeholder="Write a message…" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input type="file" name="file" className="text-sm" />
          <SubmitButton>Send</SubmitButton>
        </div>
        <p className="hint">Attachments are saved to the case documents.</p>
      </form>
    </div>
  );
}
