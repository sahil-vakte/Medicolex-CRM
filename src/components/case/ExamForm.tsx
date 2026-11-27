import { get } from '@/lib/db';
import { specConfig, specialty } from '@/lib/cases';
import { parseJson, fmtUtc } from '@/lib/util';
import SubmitButton from '../SubmitButton';
import type { ExamField } from '@/lib/specialty-config';

export default function ExamForm({ caseId, specialtyId, action, readOnly }: { caseId: number; specialtyId: number; action: (fd: FormData) => Promise<void>; readOnly?: boolean }) {
  const e = get<{ data_json: string; remarks: string | null; version: number; updated_at: string }>('SELECT * FROM exam_records WHERE case_id = ? ORDER BY id DESC LIMIT 1', [caseId]);
  const data = parseJson<Record<string, string>>(e?.data_json, {});
  const schema = specConfig(specialty(specialtyId)).exam;
  const input = (f: ExamField, name: string) => {
    const v = data[name] ?? '';
    if (f.type === 'bilateral_select' || f.type === 'select') return <select name={name} defaultValue={v} className="input py-1" disabled={readOnly}><option value=""></option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>;
    if (f.type === 'bilateral') return <div className="flex items-center gap-1"><input name={name} defaultValue={v} className="input py-1" inputMode="decimal" disabled={readOnly} />{f.unit && <span className="text-xs text-slate-500">{f.unit}</span>}</div>;
    if (f.type === 'textarea') return <textarea name={name} defaultValue={v} className="input py-1" rows={2} disabled={readOnly} />;
    return <input name={name} defaultValue={v} className="input py-1" disabled={readOnly} />;
  };
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="case_id" value={caseId} />
      {e && <p className="text-xs text-slate-500">Version {e.version}, last saved {fmtUtc(e.updated_at)}</p>}
      {schema.groups.map((g) => (
        <fieldset key={g.title}>
          <legend className="mb-2 text-sm font-semibold text-slate-900">{g.title}</legend>
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th className="w-2/5">Measure</th><th>Right</th><th>Left</th></tr></thead>
            <tbody>{g.fields.map((f) => (
              <tr key={f.key}>
                <td className="text-sm">{f.label}{f.required && <span className="text-red-500"> *</span>}</td>
                {f.type.startsWith('bilateral') ? <><td>{input(f, `${f.key}_r`)}</td><td>{input(f, `${f.key}_l`)}</td></> : <td colSpan={2}>{input(f, f.key)}</td>}
              </tr>
            ))}</tbody>
          </table></div>
        </fieldset>
      ))}
      <label className="block"><span className="label">Free-text remarks</span><textarea name="remarks" rows={4} defaultValue={e?.remarks || ''} className="input" disabled={readOnly} /></label>
      {!readOnly && <SubmitButton>Save examination findings</SubmitButton>}
    </form>
  );
}
