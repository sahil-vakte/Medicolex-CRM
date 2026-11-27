import { get } from '@/lib/db';
import { specConfig, specialty } from '@/lib/cases';
import { examLines } from '@/lib/ai';
import { parseJson } from '@/lib/util';
import { Empty } from '../ui';

export default function ExamView({ caseId, specialtyId }: { caseId: number; specialtyId: number }) {
  const e = get<{ data_json: string; remarks: string | null; version: number }>('SELECT * FROM exam_records WHERE case_id = ? ORDER BY id DESC LIMIT 1', [caseId]);
  if (!e) return <Empty>No examination findings recorded yet.</Empty>;
  const lines = examLines(specConfig(specialty(specialtyId)).exam, parseJson(e.data_json, {}));
  let group = '';
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>Measure</th><th>Right</th><th>Left</th><th>Note</th></tr></thead>
        <tbody>
          {lines.map((l, i) => {
            const head = l.group !== group ? (group = l.group) : null;
            return [
              head && <tr key={`g${i}`}><td colSpan={4} className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">{head}</td></tr>,
              <tr key={i}><td>{l.label}</td>{l.single !== undefined ? <td colSpan={2}>{l.single}</td> : <><td>{l.right}</td><td>{l.left}</td></>}<td className="text-amber-700">{l.note || ''}</td></tr>,
            ];
          })}
        </tbody>
      </table>
      {e.remarks && <p className="mt-3 text-sm"><span className="font-medium">Remarks:</span> {e.remarks}</p>}
    </div>
  );
}
