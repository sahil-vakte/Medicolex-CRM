import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import { all, get } from '@/lib/db';
import { requireDoctor } from '@/lib/auth';
import { canViewCase, getCase, STATUS_LABELS, REQUEST_TYPES } from '@/lib/cases';
import { activeAppointment } from '@/lib/booking';
import { latestTranscript } from '@/lib/transcribe';
import { PageHeader, Card, Flash, KV, StatusBadge, Tabs, Empty, Badge } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import Documents from '@/components/case/Documents';
import Messages from '@/components/case/Messages';
import QuestionnaireView from '@/components/case/Questionnaire';
import ExamForm from '@/components/case/ExamForm';
import ReportPanel from '@/components/case/ReportPanel';
import Recorder from '@/components/Recorder';
import TranscriptEditor from '@/components/TranscriptEditor';
import { sendMessageAction } from '@/lib/case-actions';
import { attendanceAction, saveExamAction, uploadPhotoAction, saveTranscriptAction, retranscribeAction, generateDraftAction, regenerateSectionAction, saveReportAction, submitReportAction, signReportAction, startResponseAction } from '@/lib/doctor-actions';
import { age, fmtDate, fmtDateTime, fmtUtc, nowLocal } from '@/lib/util';

export default async function DoctorCase({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const u = await requireDoctor();
  const { id } = await params;
  const sp = await searchParams;
  const c = getCase(Number(id));
  if (!c || !canViewCase(u, c) || c.doctor_id !== u.id) notFound();
  const tab = String(sp.tab || 'overview');
  const appt = activeAppointment(c.id);
  const consent = get<{ signed_at: string; pdf_file_id: string; wording_version: string }>('SELECT * FROM consents WHERE case_id = ? ORDER BY id DESC LIMIT 1', [c.id]);
  const recs = all<{ id: number; label: string; source: string; status: string; duration_sec: number | null; created_at: string; file_id: string }>('SELECT * FROM recordings WHERE case_id = ? ORDER BY id', [c.id]);
  const photos = all<{ file_id: string; label: string }>(`SELECT file_id, label FROM case_documents WHERE case_id = ? AND doc_type = 'exam_photo'`, [c.id]);
  const requests = all<{ id: number; type: string; body: string; status: string; created_at: string }>(`SELECT * FROM post_requests WHERE case_id = ? AND status IN ('with_doctor','answered','released') ORDER BY id DESC`, [c.id]);
  const base = `/doctor/cases/${c.id}`;
  const apptPast = appt && appt.status === 'booked' && appt.start_at <= nowLocal().slice(0, 10) + 'T23:59';
  return (
    <>
      <PageHeader back={{ href: '/doctor/cases', label: 'My cases' }} title={`${c.first_name} ${c.last_name}`} subtitle={`${c.reference} · ${c.specialty_name} · ${c.report_type_name}`}
        actions={<><StatusBadge status={c.status} label={STATUS_LABELS[c.status]} />{c.turnaround === 'urgent' && <Badge tone="red">Urgent</Badge>}</>} />
      <Flash sp={sp as Record<string, string>} />
      <Tabs base={base} active={tab} tabs={[
        { key: 'overview', label: 'Patient and instruction' }, { key: 'documents', label: 'Documents' }, { key: 'consultation', label: 'Consultation' },
        { key: 'recordings', label: 'Recordings and transcripts', count: recs.length }, { key: 'report', label: 'Report', count: requests.filter((r) => r.status === 'with_doctor').length }, { key: 'messages', label: 'Messages' },
      ]} />
      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Patient">
            <KV rows={[['Name', `${c.first_name} ${c.last_name}`], ['Date of birth', `${fmtDate(c.dob)} (aged ${age(c.dob)})`], ['Hand dominance', c.hand_dominance], ['Occupation', c.occupation], ['Injured side', c.injured_side], ['Phone', c.c_phone],
              ['Accessibility', c.accessibility_needs || 'None stated'], ['Interpreter', c.interpreter_needed ? `Yes – ${c.interpreter_language || 'language TBC'}` : 'No']]} />
          </Card>
          <Card title="Instruction">
            <KV rows={[['Instructing firm', c.firm_name], ['Claim type', c.claim_type], ['Incident date', fmtDate(c.incident_date)], ['Incident type', c.incident_type], ['Turnaround', c.turnaround], ['Report due', fmtDate(c.target_release_by)]]} />
            <p className="mt-3 text-sm"><span className="font-medium">Injury: </span>{c.injury_description}</p>
            {c.special_requirements && <p className="mt-2 text-sm"><span className="font-medium">Special requirements: </span>{c.special_requirements}</p>}
          </Card>
          <Card title="Pre-consultation questionnaire" className="lg:col-span-2"><QuestionnaireView caseId={c.id} specialtyId={c.specialty_id} /></Card>
        </div>
      )}
      {tab === 'documents' && <Card title="Case documents"><Documents caseId={c.id} /></Card>}
      {tab === 'consultation' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Appointment">
              {appt ? <>
                <KV rows={[['When', fmtDateTime(appt.start_at)], ['Venue', `${appt.venue_name}, ${appt.venue_address}`], ['Status', appt.status], ['Booked by', appt.booked_by]]} />
                {appt.status === 'booked' && (
                  <form action={attendanceAction} className="mt-4 flex gap-2">
                    <input type="hidden" name="case_id" value={c.id} />
                    <SubmitButton name="outcome" value="attended" disabled={!apptPast}>Mark attended</SubmitButton>
                    <SubmitButton className="btn-danger" name="outcome" value="dna" confirm="Record that the claimant did not attend? A DNA fee will be charged and a rebooking link sent." disabled={!apptPast}>Did not attend</SubmitButton>
                  </form>
                )}
                {appt.status === 'booked' && !apptPast && <p className="hint mt-2">You can record attendance on the day of the appointment.</p>}
              </> : <Empty>No appointment booked yet.</Empty>}
            </Card>
            <Card title="Consent">
              {consent ? <div className="text-sm"><Badge tone="green">Signed</Badge> on {fmtUtc(consent.signed_at)} (wording v{consent.wording_version}). <a className="link" href={appPath(`/api/files/${consent.pdf_file_id}?inline=1`)} target="_blank">View consent form</a></div>
                : <div className="text-sm text-red-700">Consent has not been signed. Recording and photographs are blocked until the claimant signs.</div>}
            </Card>
          </div>
          <Card title="Record the consultation"><Recorder caseId={c.id} consented={!!consent} /></Card>
          <Card title="Examination findings"><ExamForm caseId={c.id} specialtyId={c.specialty_id} action={saveExamAction} /></Card>
          <Card title="Examination photos">
            {photos.length > 0 && <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{photos.map((p) => <a key={p.file_id} href={appPath(`/api/files/${p.file_id}?inline=1`)} target="_blank"><img src={appPath(`/api/files/${p.file_id}?inline=1`)} alt={p.label} className="h-32 w-full rounded-md object-cover" /><div className="mt-1 text-xs text-slate-500">{p.label}</div></a>)}</div>}
            <form action={uploadPhotoAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="case_id" value={c.id} />
              <label className="block"><span className="label">Photos</span><input type="file" name="photos" accept="image/*" capture="environment" multiple className="input" required /></label>
              <label className="block"><span className="label">Caption</span><input name="caption" className="input" placeholder="e.g. Right wrist scar, dorsal view" /></label>
              <SubmitButton disabled={!consent}>Upload photos</SubmitButton>
            </form>
            <p className="hint mt-2">Photos are never shown to the solicitor unless included in the report.</p>
          </Card>
        </div>
      )}
      {tab === 'recordings' && (
        <div className="space-y-6">
          {!recs.length && <Empty>No recordings yet. Record from the Consultation tab, or upload existing audio there.</Empty>}
          {recs.map((r) => {
            const t = latestTranscript(r.id);
            return (
              <Card key={r.id} title={<span>{r.label} <Badge tone="grey">{r.source}</Badge> <StatusBadge status={r.status} /></span>} actions={<span className="text-xs text-slate-500">{fmtUtc(r.created_at)}</span>}>
                {t ? <>
                  <p className="mb-2 text-xs text-slate-500">Transcript version {t.version} {t.is_machine ? `(machine – ${t.provider})` : '(edited)'} · speaker-separated</p>
                  <TranscriptEditor recordingId={r.id} audioUrl={r.status === 'deleted' ? null : appPath(`/api/files/${r.file_id}?inline=1`)} segments={t.segments} speakers={t.speakers} action={saveTranscriptAction} />
                </> : <div className="text-sm text-slate-500">{r.status === 'failed' ? 'Transcription failed.' : 'Transcription in progress… refresh in a moment.'}</div>}
                {(r.status === 'failed' || !t) && <form action={retranscribeAction} className="mt-3"><input type="hidden" name="recording_id" value={r.id} /><SubmitButton className="btn btn-sm">Run transcription again</SubmitButton></form>}
              </Card>
            );
          })}
        </div>
      )}
      {tab === 'report' && (
        <div className="space-y-6">
          {requests.filter((r) => r.status === 'with_doctor').map((r) => {
            const started = get<{ id: number }>('SELECT id FROM reports WHERE request_id = ?', [r.id]);
            return (
              <div key={r.id} className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm">
                <div className="mb-1 font-semibold text-amber-900">{REQUEST_TYPES[r.type]} from the solicitor ({fmtUtc(r.created_at)})</div>
                <p className="mb-3 whitespace-pre-wrap">{r.body}</p>
                {started ? <a className="btn btn-sm" href={`${base}?tab=report&r=${started.id}`}>Open your response</a>
                  : <form action={startResponseAction}><input type="hidden" name="case_id" value={c.id} /><input type="hidden" name="request_id" value={r.id} /><SubmitButton className="btn-primary btn-sm">Start response</SubmitButton></form>}
              </div>
            );
          })}
          <ReportPanel caseId={c.id} mode="doctor" sp={sp} base={`${base}?tab=report`} actions={{ generate: generateDraftAction, regen: regenerateSectionAction, save: saveReportAction, submit: submitReportAction, sign: signReportAction }} />
        </div>
      )}
      {tab === 'messages' && <Card title="Messages with Medicolex"><Messages caseId={c.id} type="doctor" user={u} send={sendMessageAction} /></Card>}
    </>
  );
}
