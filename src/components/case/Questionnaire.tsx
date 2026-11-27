import { get } from '@/lib/db';
import { specConfig, specialty } from '@/lib/cases';
import { COMMON_QUESTIONNAIRE } from '@/lib/specialty-config';
import { fmtUtc, parseJson } from '@/lib/util';
import { Empty } from '../ui';

export default function QuestionnaireView({ caseId, specialtyId }: { caseId: number; specialtyId: number }) {
  const q = get<{ answers_json: string; submitted_at: string }>('SELECT * FROM questionnaires WHERE case_id = ?', [caseId]);
  if (!q) return <Empty>The claimant has not completed the questionnaire yet.</Empty>;
  const a = parseJson<Record<string, string>>(q.answers_json, {});
  const sections = [...COMMON_QUESTIONNAIRE.sections, ...specConfig(specialty(specialtyId)).questionnaire.sections];
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Submitted {fmtUtc(q.submitted_at)}</p>
      {sections.map((s) => (
        <div key={s.title}>
          <h3 className="mb-2 text-sm">{s.title}</h3>
          <dl className="space-y-2">
            {s.questions.map((qq) => (
              <div key={qq.key} className="grid gap-1 sm:grid-cols-[1fr_1.2fr]">
                <dt className="text-sm text-slate-500">{qq.label}</dt>
                <dd className="text-sm text-slate-900">{a[qq.key] || '—'}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
