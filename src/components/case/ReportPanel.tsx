import { appPath } from '@/lib/app-path';
import Link from 'next/link';
import { all, get } from '@/lib/db';
import { getCase, specConfig, specialty, REQUEST_TYPES } from '@/lib/cases';
import { reportsForCase, versions, version, getReport, wordDiff, latestSignature, sectionsFor, REPORT_KIND_LABEL, REPORT_STATUS_LABEL, type Report } from '@/lib/reports';
import { COMMON_QA } from '@/lib/specialty-config';
import type { Source } from '@/lib/ai';
import { fmtUtc, parseJson } from '@/lib/util';
import { Badge, Card, Empty, StatusBadge } from '../ui';
import SubmitButton from '../SubmitButton';
import SignaturePad from '../SignaturePad';

type Actions = {
  generate?: (fd: FormData) => Promise<void>; regen?: (section: string, fd: FormData) => Promise<void>; save?: (fd: FormData) => Promise<void>; submit?: (fd: FormData) => Promise<void>;
  sign?: (fd: FormData) => Promise<void>; qa?: (fd: FormData) => Promise<void>; release?: (fd: FormData) => Promise<void>;
};

export default function ReportPanel({ caseId, mode, sp, base, actions }: { caseId: number; mode: 'doctor' | 'admin'; sp: Record<string, string | string[] | undefined>; base: string; actions: Actions }) {
  const c = getCase(caseId)!;
  const list = reportsForCase(caseId);
  const cfg = specConfig(specialty(c.specialty_id));
  const r: Report | undefined = sp.r ? getReport(Number(sp.r)) : list.find((x) => x.kind === 'main') || list[0];
  if (!r || r.case_id !== caseId) {
    return (
      <Card title="Report">
        {mode === 'doctor' && ['attended', 'drafting'].includes(c.status) && actions.generate ? (
          <form action={actions.generate} className="space-y-3">
            <input type="hidden" name="case_id" value={caseId} />
            <p className="text-sm text-slate-600">Generate a first draft from the {cfg.template.title.toLowerCase()} template, the instruction, documents, questionnaire, examination findings and transcripts. You stay fully in control: every section can be edited, regenerated or rewritten, and nothing is released without your signature.</p>
            <SubmitButton>Generate AI first draft</SubmitButton>
          </form>
        ) : <Empty>No report has been started yet.</Empty>}
      </Card>
    );
  }
  const vers = versions(r.id);
  const cur = r.current_version ? version(r.id, r.current_version) : undefined;
  const sections = parseJson<Record<string, string>>(cur?.sections_json, {});
  const flags = parseJson<Record<string, boolean>>(cur?.ai_flags_json, {});
  const sources = parseJson<Source[]>(cur?.sources_json, []);
  const qaLast = get<{ comments: string; outcome: string; created_at: string; checklist_json: string; version: number }>('SELECT * FROM qa_reviews WHERE report_id = ? ORDER BY id DESC LIMIT 1', [r.id]);
  const editable = mode === 'doctor' && ['drafting', 'returned'].includes(r.status) && c.doctor_id !== null;
  const sig = latestSignature(r.id, r.current_version);
  const tplSections = sectionsFor(r.kind, cfg.template);
  const req = r.request_id ? get<{ type: string; body: string }>('SELECT * FROM post_requests WHERE id = ?', [r.request_id]) : null;
  const cvRaw = sp.cv;
  const compare = (Array.isArray(cvRaw) ? cvRaw : cvRaw ? [cvRaw] : String(sp.compare || '').split(',')).map(Number).filter(Boolean);
  const placeholders = Object.values(sections).join(' ').match(/\[Doctor to confirm\]/g)?.length || 0;
  const srcLink = (ref: string) => sources.find((s) => s.ref === ref);

  return (
    <div className="space-y-6">
      {list.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {list.map((x) => <Link key={x.id} href={`${base}&r=${x.id}`} className={`btn btn-sm ${x.id === r.id ? 'border-brand-600 text-brand-700' : ''}`}>{REPORT_KIND_LABEL[x.kind]} <StatusBadge status={x.status} label={REPORT_STATUS_LABEL[x.status]} /></Link>)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>{REPORT_KIND_LABEL[r.kind]} <span className="text-sm font-normal text-slate-500">· version {r.current_version || '—'}</span></h2>
          <div className="mt-1 flex flex-wrap gap-2"><StatusBadge status={r.status} label={REPORT_STATUS_LABEL[r.status]} />{placeholders > 0 && <Badge tone="amber">{placeholders} “[Doctor to confirm]” placeholder(s)</Badge>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.current_version > 0 && <a className="btn" href={appPath(`/api/pdf/report/${r.id}?v=${r.current_version}`)} target="_blank">Preview draft PDF</a>}
          {sig && <a className="btn-primary" href={appPath(`/api/files/${sig.pdf_file_id}`)}>Signed PDF (v{sig.version})</a>}
        </div>
      </div>

      {req && <Card title={`${REQUEST_TYPES[req.type]} from the solicitor`}><p className="whitespace-pre-wrap text-sm">{req.body}</p></Card>}

      {qaLast && (mode === 'doctor' ? r.status === 'returned' : true) && (
        <div className={`rounded-md border px-4 py-3 text-sm ${qaLast.outcome === 'returned' ? 'border-red-200 bg-red-50 text-red-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
          <span className="font-semibold">QA {qaLast.outcome === 'returned' ? 'returned' : 'approved'} v{qaLast.version} ({fmtUtc(qaLast.created_at)}):</span> {qaLast.comments || 'No comments.'}
        </div>
      )}

      {/* Editor / viewer */}
      <form action={editable ? actions.save : undefined} className="space-y-4">
        <input type="hidden" name="report_id" value={r.id} />
        <input type="hidden" name="case_id" value={caseId} />
        {tplSections.map((s, i) => (
          <section key={s.key} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
              <h3 className="text-sm">{i + 1}. {s.title} {s.locked && <Badge tone="grey">Fixed template text</Badge>} {flags[s.key] && !s.locked && <Badge tone="purple">AI-generated – not yet edited</Badge>}</h3>
              {editable && !s.locked && actions.regen && ['main', 'amendment', 'reexam'].includes(r.kind) && (
                <button formAction={actions.regen.bind(null, s.key)} className="btn btn-sm" title="Replace this section with a new AI draft; your edits to other sections are kept">Regenerate with AI</button>
              )}
            </div>
            <div className="p-4">
              {s.guidance && editable && <p className="mb-2 text-xs text-slate-500">{s.guidance}</p>}
              {s.locked ? <p className="whitespace-pre-wrap text-sm text-slate-600">{s.fixed_text}</p>
                : editable ? <textarea name={`s_${s.key}`} defaultValue={sections[s.key] || ''} rows={Math.min(18, Math.max(4, Math.ceil((sections[s.key] || '').length / 95) + 1))} className="input font-[inherit] text-sm leading-relaxed" />
                : <p className="whitespace-pre-wrap text-sm leading-relaxed">{renderWithRefs(sections[s.key] || '—', srcLink)}</p>}
            </div>
          </section>
        ))}
        {editable && (
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-white/95 p-3 shadow">
            <input name="note" placeholder="Version note (optional)" className="input max-w-xs" />
            <SubmitButton>Save as new version</SubmitButton>
            {actions.submit && <button formAction={actions.submit} className="btn" disabled={!r.current_version}>Save and submit for QA</button>}
          </div>
        )}
      </form>

      {sources.length > 0 && (
        <Card title="Sources the draft refers to">
          <ul className="space-y-1 text-sm">{sources.map((s) => (
            <li key={s.ref}><Badge tone="brand">{s.ref}</Badge> {s.fileId ? <a className="link" href={appPath(`/api/files/${s.fileId}?inline=1`)} target="_blank">{s.label}</a> : s.label}</li>
          ))}</ul>
          <p className="hint mt-2">Each reference in the text (for example [S2]) points to its source so you can check every statement.</p>
        </Card>
      )}

      {mode === 'admin' && r.status === 'in_qa' && actions.qa && (
        <Card title="QA review">
          <form action={actions.qa} className="space-y-3">
            <input type="hidden" name="report_id" value={r.id} /><input type="hidden" name="case_id" value={caseId} />
            {[...COMMON_QA, ...cfg.qa].map((q) => <label key={q.key} className="flex items-start gap-2 text-sm"><input type="checkbox" name={`qa_${q.key}`} className="mt-1" /> {q.label}</label>)}
            <label className="block"><span className="label">Comments to the expert</span><textarea name="comments" className="input" rows={3} /></label>
            <div className="flex gap-2">
              <SubmitButton name="outcome" value="approved">Approve – send for signature</SubmitButton>
              <SubmitButton className="btn-danger" name="outcome" value="returned">Return to expert</SubmitButton>
            </div>
            <p className="hint">Approval needs every checklist item ticked.</p>
          </form>
        </Card>
      )}

      {mode === 'doctor' && r.status === 'awaiting_signature' && actions.sign && (
        <Card title="Sign this report">
          <form action={actions.sign} className="space-y-3">
            <input type="hidden" name="report_id" value={r.id} /><input type="hidden" name="case_id" value={caseId} />
            <p className="text-sm text-slate-600">By signing you confirm the expert's declaration and statement of truth for version {r.current_version}. The signed PDF is locked; any later change creates a new version that must be signed again.</p>
            <a className="btn btn-sm" href={appPath(`/api/pdf/report/${r.id}?v=${r.current_version}`)} target="_blank">Read the final PDF before signing</a>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="use_stored" defaultChecked /> Use my stored signature (or untick and draw below)</label>
            <SignaturePad />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" required className="mt-1" /> I have read the report and agree to sign it.</label>
            <SubmitButton>Sign report</SubmitButton>
          </form>
        </Card>
      )}

      {mode === 'admin' && r.status === 'signed' && actions.release && (
        <Card title="Release to solicitor">
          <form action={actions.release} className="flex flex-wrap items-center justify-between gap-3">
            <input type="hidden" name="report_id" value={r.id} /><input type="hidden" name="case_id" value={caseId} />
            <p className="text-sm text-slate-600">The signed PDF will be made available in the solicitor portal{r.kind === 'main' ? ', the invoice raised and the expert fee recorded' : ''}.</p>
            <SubmitButton confirm="Release this report to the solicitor?">Release report</SubmitButton>
          </form>
        </Card>
      )}

      {mode === 'doctor' && ['signed', 'released'].includes(r.status) && actions.save && (
        <form action={actions.save} className="rounded-md border border-slate-200 bg-white p-3 text-sm">
          <input type="hidden" name="report_id" value={r.id} /><input type="hidden" name="case_id" value={caseId} /><input type="hidden" name="new_version" value="1" />
          <span className="mr-3 text-slate-600">Need to change a signed report? This creates a new numbered version that must go through QA and be signed again.</span>
          <SubmitButton className="btn btn-sm" confirm="Create a new editable version?">Start new version</SubmitButton>
        </form>
      )}

      <Card title="Version history">
        {!vers.length ? <Empty>No versions yet.</Empty> : (
          <form className="space-y-3" action={base.split('?')[0]}>
            <input type="hidden" name="tab" value="report" /><input type="hidden" name="r" value={r.id} />
            <table className="tbl"><thead><tr><th>Compare</th><th>Version</th><th>Author</th><th>Note</th><th>Saved</th><th></th></tr></thead><tbody>
              {vers.map((v) => {
                const s = all<{ id: number }>('SELECT id FROM signatures WHERE report_id = ? AND version = ?', [r.id, v.version]);
                return <tr key={v.id}><td><input type="checkbox" name="cv" value={v.version} defaultChecked={compare.includes(v.version)} /></td><td>v{v.version} {s.length > 0 && <Badge tone="green">signed</Badge>}</td><td>{v.author || '—'}</td><td className="text-xs">{v.note}</td><td className="text-xs">{fmtUtc(v.created_at)}</td>
                  <td><a className="btn btn-sm" href={appPath(`/api/pdf/report/${r.id}?v=${v.version}`)} target="_blank">PDF</a></td></tr>;
              })}
            </tbody></table>
            <button className="btn btn-sm">Compare selected (choose two)</button>
          </form>
        )}
        {compare.length === 2 && <VersionDiff reportId={r.id} a={Math.min(...compare)} b={Math.max(...compare)} titles={tplSections.map((s) => [s.key, s.title])} />}
      </Card>
    </div>
  );
}

function renderWithRefs(text: string, find: (ref: string) => Source | undefined) {
  const parts = text.split(/(\[[A-Z]\d+\])/g);
  return parts.map((p, i) => {
    const m = /^\[([A-Z]\d+)\]$/.exec(p);
    if (!m) return <span key={i}>{p}</span>;
    const s = find(m[1]);
    return s?.fileId ? <a key={i} href={appPath(`/api/files/${s.fileId}?inline=1`)} target="_blank" className="mx-0.5 rounded bg-brand-50 px-1 text-xs text-brand-700 no-underline" title={s.label}>{p}</a> : <span key={i} className="mx-0.5 rounded bg-slate-100 px-1 text-xs text-slate-600" title={s?.label}>{p}</span>;
  });
}

function VersionDiff({ reportId, a, b, titles }: { reportId: number; a: number; b: number; titles: string[][] }) {
  const A = parseJson<Record<string, string>>(version(reportId, a)?.sections_json, {});
  const B = parseJson<Record<string, string>>(version(reportId, b)?.sections_json, {});
  const changed = titles.filter(([k]) => (A[k] || '') !== (B[k] || ''));
  return (
    <div className="mt-5 space-y-4">
      <h3>Changes from v{a} to v{b} ({changed.length} section{changed.length === 1 ? '' : 's'})</h3>
      {!changed.length && <Empty>No differences.</Empty>}
      {changed.map(([k, t]) => (
        <div key={k} className="rounded-md border border-slate-200 p-3">
          <div className="mb-1 text-xs font-semibold uppercase text-slate-500">{t}</div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{wordDiff(A[k] || '', B[k] || '').map((d, i) => d.t === 'same' ? <span key={i}>{d.w}</span> : d.t === 'add' ? <ins key={i} className="bg-emerald-100 no-underline">{d.w}</ins> : <del key={i} className="bg-red-100 text-red-800">{d.w}</del>)}</p>
        </div>
      ))}
    </div>
  );
}
