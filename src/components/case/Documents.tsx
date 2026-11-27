import { appPath } from '@/lib/app-path';
import { all } from '@/lib/db';
import { DOC_TYPES } from '@/lib/cases';
import { fmtUtc } from '@/lib/util';
import { Empty, Badge } from '../ui';
import SubmitButton from '../SubmitButton';

type Doc = { id: number; file_id: string; doc_type: string; label: string | null; page_count: number | null; original_name: string; size: number; mime: string; created_at: string; uploader: string | null; solicitor_visible: number };

export function caseDocs(caseId: number, opts: { solicitor?: boolean; includePhotos?: boolean } = {}) {
  return all<Doc>(`SELECT cd.*, f.original_name, f.size, f.mime, u.name AS uploader FROM case_documents cd JOIN files f ON f.id = cd.file_id LEFT JOIN users u ON u.id = cd.uploaded_by
    WHERE cd.case_id = ? ${opts.solicitor ? `AND cd.solicitor_visible = 1 AND cd.doc_type != 'exam_photo'` : ''} ${opts.includePhotos === false ? `AND cd.doc_type != 'exam_photo'` : ''} ORDER BY cd.doc_type = 'report' DESC, cd.id`, [caseId]);
}

export default function Documents({ caseId, solicitor = false, upload, includePhotos = true, allowedTypes }: { caseId: number; solicitor?: boolean; upload?: (fd: FormData) => Promise<void>; includePhotos?: boolean; allowedTypes?: string[] }) {
  const docs = caseDocs(caseId, { solicitor, includePhotos });
  const groups: Record<string, Doc[]> = {};
  for (const d of docs) (groups[d.doc_type] ||= []).push(d);
  const types = allowedTypes || ['instruction', 'medical_records', 'gp_notes', 'imaging', 'witness', 'ncs', 'other'];
  return (
    <div className="space-y-5">
      {!docs.length && <Empty>No documents yet.</Empty>}
      {Object.entries(groups).map(([type, list]) => (
        <div key={type}>
          <h3 className="mb-2 text-sm">{DOC_TYPES[type] || type} <span className="text-slate-400">({list.length})</span></h3>
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="tbl">
              <thead><tr><th>Document</th><th>Pages</th><th>Uploaded</th><th></th></tr></thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className="font-medium">{d.label || d.original_name}</div>
                      <div className="text-xs text-slate-500">{d.original_name} · {(d.size / 1024).toFixed(0)} KB {d.doc_type === 'report' && <Badge tone="green">Signed report</Badge>}</div>
                    </td>
                    <td>{d.page_count ?? '—'}</td>
                    <td className="text-xs text-slate-500">{fmtUtc(d.created_at)}{d.uploader && !solicitor ? <><br />{d.uploader}</> : null}</td>
                    <td className="whitespace-nowrap text-right">
                      {(d.mime.startsWith('image/') || d.mime === 'application/pdf') && <a className="btn btn-sm mr-1" href={appPath(`/api/files/${d.file_id}?inline=1`)} target="_blank">View</a>}
                      <a className="btn btn-sm" href={appPath(`/api/files/${d.file_id}`)}>Download</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {upload && (
        <form action={upload} className="rounded-md border border-dashed border-slate-300 p-4">
          <input type="hidden" name="case_id" value={caseId} />
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="block"><span className="label">Document type</span>
              <select name="doc_type" className="input" required>{types.map((t) => <option key={t} value={t}>{DOC_TYPES[t]}</option>)}</select>
            </label>
            <label className="block"><span className="label">Files (PDF, Word, images, DICOM exports – up to 500 MB each)</span>
              <input type="file" name="files" multiple required className="input" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.tif,.tiff,.dcm,.zip,.txt" />
            </label>
            <SubmitButton>Upload</SubmitButton>
          </div>
          <p className="hint">Every file is virus-scanned and stored encrypted on the Medicolex server.</p>
        </form>
      )}
    </div>
  );
}
