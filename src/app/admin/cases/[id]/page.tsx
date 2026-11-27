import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { all, get } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { getCase, STATUS_LABELS, REQUEST_TYPES, turnaroundRisk } from '@/lib/cases';
import { activeAppointment, openSlotsForCase } from '@/lib/booking';
import { latestTranscript } from '@/lib/transcribe';
import { PageHeader, Card, Flash, KV, StatusBadge, Tabs, Empty, Badge, Field } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import Timeline from '@/components/case/Timeline';
import Documents from '@/components/case/Documents';
import Messages from '@/components/case/Messages';
import QuestionnaireView from '@/components/case/Questionnaire';
import ExamView from '@/components/case/ExamView';
import ReportPanel from '@/components/case/ReportPanel';
import TranscriptEditor from '@/components/TranscriptEditor';
import AllocatePanel from '@/components/AllocatePanel';
import RequestDecision from '@/components/RequestDecision';
import { uploadDocumentsAction, sendMessageAction } from '@/lib/case-actions';
import * as A from '@/lib/admin-actions';
import { age, fmtDate, fmtDateTime, fmtUtc, money, nowUtc } from '@/lib/util';

export default async function AdminCase({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff();
  const u = await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const c = getCase(Number(id));
  if (!c) notFound();
  const tab = String(sp.tab || 'overview');
  const base = `/admin/cases/${c.id}`;
  const appt = activeAppointment(c.id);
  const offers = all<{ id: number; doctor: string; status: string; sent_at: string; expires_at: string; reason: string | null; conflict_json: string | null; responded_at: string | null }>('SELECT o.*, u.name AS doctor FROM offers o JOIN users u ON u.id = o.doctor_id WHERE o.case_id = ? ORDER BY o.id DESC', [c.id]);
  const link = get<{ expires_at: string; dob_attempts: number; locked: number; last_used_at: string | null; created_at: string }>('SELECT * FROM magic_links WHERE case_id = ? AND revoked = 0 ORDER BY id DESC LIMIT 1', [c.id]);
  const consent = get<{ signed_at: string; pdf_file_id: string; wording_version: string; signed_name: string }>('SELECT * FROM consents WHERE case_id = ? ORDER BY id DESC LIMIT 1', [c.id]);
  const recs = all<{ id: number; label: string; source: string; status: string; created_at: string; file_id: string }>('SELECT * FROM recordings WHERE case_id = ? ORDER BY id', [c.id]);
  const photos = all<{ file_id: string; label: string }>(`SELECT file_id, label FROM case_documents WHERE case_id = ? AND doc_type = 'exam_photo'`, [c.id]);
  const requests = all<{ id: number; type: string; body: string; status: string; fee_pence: number; admin_note: string | null; created_at: string; raised_by_name: string }>('SELECT p.*, u.name AS raised_by_name FROM post_requests p LEFT JOIN users u ON u.id = p.raised_by WHERE p.case_id = ? ORDER BY p.id DESC', [c.id]);
  const charges = all<{ id: number; description: string; amount_pence: number; invoice_id: number | null; number: string | null; created_at: string }>('SELECT ch.*, i.number FROM charges ch LEFT JOIN invoices i ON i.id = ch.invoice_id WHERE ch.case_id = ? ORDER BY ch.id', [c.id]);
  const invoices = all<{ id: number; number: string; total_pence: number; paid_pence: number; credited_pence: number; status: string; due_date: string | null; terms: string }>('SELECT DISTINCT i.* FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id WHERE l.case_id = ?', [c.id]);
  const fees = all<{ description: string; amount_pence: number; doctor: string; number: string | null; status: string | null }>('SELECT e.*, u.name AS doctor, s.number, s.status FROM doctor_fee_entries e JOIN users u ON u.id = e.doctor_id LEFT JOIN doctor_statements s ON s.id = e.statement_id WHERE e.case_id = ?', [c.id]);
  const risk = turnaroundRisk(c);
  const openReq = requests.filter((r) => r.status === 'submitted').length;
  return (
    <>
      <PageHeader back={{ href: '/admin/cases', label: 'Cases' }} title={`${c.reference} · ${c.first_name} ${c.last_name}`}
        subtitle={<span>{c.specialty_name} · {c.firm_name} ({c.fee_earner_name}) · Expert: {c.doctor_name || '—'}</span>}
        actions={<><StatusBadge status={c.status} label={STATUS_LABELS[c.status]} />{c.turnaround === 'urgent' && <Badge tone="red">Urgent</Badge>}{risk !== 'ok' && <Badge tone={risk === 'breached' ? 'red' : 'amber'}>{risk === 'breached' ? 'Target breached' : 'Target at risk'}</Badge>}</>} />
      <Flash sp={sp as Record<string, string>} />
      {c.status === 'on_hold' && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">On hold: {c.hold_reason}</div>}
      <Tabs base={base} active={tab} tabs={[
        { key: 'overview', label: 'Overview' }, { key: 'documents', label: 'Documents' }, { key: 'allocation', label: 'Allocation' }, { key: 'appointment', label: 'Patient and booking' },
        { key: 'consultation', label: 'Consultation', count: recs.length }, { key: 'report', label: 'Report and QA' }, { key: 'requests', label: 'Requests', count: openReq },
        { key: 'msg-solicitor', label: 'Messages: solicitor' }, { key: 'msg-doctor', label: 'Messages: expert' }, { key: 'finance', label: 'Finance' },
      ]} />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <Card title="Case details">
              <KV rows={[['Claimant', `${c.first_name} ${c.last_name}`], ['Date of birth', `${fmtDate(c.dob)} (aged ${age(c.dob)})`], ['Contact', `${c.c_phone || ''} · ${c.c_email || ''}`], ['Address', `${c.c_address || ''} ${c.c_postcode || ''}`],
                ['Hand dominance', c.hand_dominance], ['Occupation', c.occupation], ['Report type', c.report_type_name], ['Claim type', c.claim_type], ['Incident', `${fmtDate(c.incident_date)} · ${c.incident_type}`], ['Injured side', c.injured_side],
                ['Price (ex VAT)', money(c.price_pence)], ['Solicitor ref', c.solicitor_ref], ['Target appointment by', fmtDate(c.target_appointment_by)], ['Target report by', fmtDate(c.target_release_by)],
                ['Interpreter', c.interpreter_needed ? `Yes – ${c.interpreter_language || '?'}` : 'No'], ['Accessibility', c.accessibility_needs || '—'], ['DNA count', String(c.dna_count)], ['Received', fmtUtc(c.submitted_at)]]} />
              <p className="mt-3 text-sm"><span className="font-medium">Injury: </span>{c.injury_description}</p>
              {c.special_requirements && <p className="mt-1 text-sm"><span className="font-medium">Special requirements: </span>{c.special_requirements}</p>}
            </Card>
            <details className="card">
              <summary className="cursor-pointer px-5 py-3 font-semibold">Edit case details</summary>
              <form action={A.editCaseAction} className="grid gap-3 p-5 sm:grid-cols-2">
                <input type="hidden" name="case_id" value={c.id} />
                <Field label="First name" name="first_name" defaultValue={c.first_name} required /><Field label="Last name" name="last_name" defaultValue={c.last_name} required />
                <Field label="Date of birth" name="dob" type="date" defaultValue={c.dob} required /><Field label="NHS number" name="nhs_number" defaultValue={c.nhs_number} />
                <Field label="Address" name="address" defaultValue={c.c_address} /><Field label="Postcode" name="postcode" defaultValue={c.c_postcode} />
                <Field label="Phone" name="phone" defaultValue={c.c_phone} /><Field label="Email" name="email" type="email" defaultValue={c.c_email} />
                <Field label="Hand dominance" name="hand_dominance" defaultValue={c.hand_dominance} /><Field label="Occupation" name="occupation" defaultValue={c.occupation} />
                <Field label="Solicitor ref" name="solicitor_ref" defaultValue={c.solicitor_ref} /><Field label="Incident date" name="incident_date" type="date" defaultValue={c.incident_date} />
                <Field label="Injured side" name="injured_side" defaultValue={c.injured_side} />
                <label className="block"><span className="label">Turnaround</span><select name="turnaround" defaultValue={c.turnaround} className="input"><option value="standard">Standard</option><option value="urgent">Urgent</option></select></label>
                <Field label="Target appointment by" name="target_appointment_by" type="date" defaultValue={c.target_appointment_by} /><Field label="Target report by" name="target_release_by" type="date" defaultValue={c.target_release_by} />
                <Field label="Agreed price (£, ex VAT)" name="price" defaultValue={(c.price_pence / 100).toFixed(2)} />
                <label className="block sm:col-span-2"><span className="label">Injury description</span><textarea name="injury_description" defaultValue={c.injury_description || ''} className="input" rows={3} /></label>
                <label className="block sm:col-span-2"><span className="label">Special requirements</span><textarea name="special_requirements" defaultValue={c.special_requirements || ''} className="input" rows={2} /></label>
                <div><SubmitButton>Save</SubmitButton></div>
              </form>
            </details>
            <Card title="Case controls">
              <div className="grid gap-4 sm:grid-cols-2">
                {c.status !== 'on_hold' && c.status !== 'cancelled' && (
                  <form action={A.holdCaseAction} className="space-y-2"><input type="hidden" name="case_id" value={c.id} /><input type="hidden" name="op" value="hold" />
                    <input name="reason" className="input" placeholder="Reason for hold" required /><SubmitButton className="btn">Put on hold</SubmitButton></form>
                )}
                {c.status === 'on_hold' && <form action={A.holdCaseAction}><input type="hidden" name="case_id" value={c.id} /><input type="hidden" name="op" value="resume" /><SubmitButton>Take off hold</SubmitButton></form>}
                {!['cancelled', 'closed'].includes(c.status) && (
                  <form action={A.holdCaseAction} className="space-y-2"><input type="hidden" name="case_id" value={c.id} /><input type="hidden" name="op" value="cancel" />
                    <input name="reason" className="input" placeholder="Reason for cancelling" required /><SubmitButton className="btn-danger" confirm="Cancel this case? The appointment and patient link will be cancelled.">Cancel case</SubmitButton></form>
                )}
              </div>
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h3 className="mb-2 text-sm">Data protection (claimant rights)</h3>
                <div className="flex flex-wrap gap-2">
                  <a href={appPath(`/api/dsr/${c.id}`)} className="btn btn-sm">Export claimant data (subject access)</a>
                  <form action={A.holdCaseAction}><input type="hidden" name="case_id" value={c.id} /><input type="hidden" name="op" value="restrict" /><SubmitButton className="btn btn-sm" confirm="Restrict processing? The case will be put on hold and the patient link revoked.">Restrict processing</SubmitButton></form>
                </div>
              </div>
            </Card>
          </div>
          <Card title="Timeline"><Timeline caseId={c.id} /></Card>
        </div>
      )}

      {tab === 'documents' && <Card title="Documents"><Documents caseId={c.id} upload={uploadDocumentsAction} /></Card>}

      {tab === 'allocation' && (
        <div className="space-y-6">
          {c.status === 'awaiting_allocation' && <AllocatePanel caseId={c.id} specialtyId={c.specialty_id} action={A.allocateAction} back={`${base}?tab=allocation`} />}
          {c.status === 'offered' && <form action={A.withdrawOfferAction} className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 p-3 text-sm"><input type="hidden" name="case_id" value={c.id} /><span>Waiting for {c.doctor_name} to respond.</span><SubmitButton className="btn btn-sm">Withdraw offer</SubmitButton></form>}
          <Card title="Offer history" pad={false}>
            {!offers.length ? <div className="p-5"><Empty>No offers yet.</Empty></div> : (
              <table className="tbl"><thead><tr><th>Doctor</th><th>Status</th><th>Sent</th><th>Expires / responded</th><th>Conflict declaration / reason</th></tr></thead><tbody>
                {offers.map((o) => {
                  const cj = o.conflict_json ? JSON.parse(o.conflict_json) : null;
                  return <tr key={o.id}><td>{o.doctor}</td><td><StatusBadge status={o.status} /></td><td className="text-xs">{fmtUtc(o.sent_at)}</td><td className="text-xs">{o.responded_at ? fmtUtc(o.responded_at) : `expires ${fmtUtc(o.expires_at)}`}{o.status === 'pending' && o.expires_at < nowUtc() && ' (overdue)'}</td>
                    <td className="text-xs">{cj ? `No treating relationship ✓ · No link to parties ✓ · Independent ✓${cj.notes ? ' · ' + cj.notes : ''}` : o.reason || '—'}</td></tr>;
                })}
              </tbody></table>
            )}
          </Card>
        </div>
      )}

      {tab === 'appointment' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <Card title="Current appointment">
              {appt ? <>
                <KV rows={[['When', fmtDateTime(appt.start_at)], ['Venue', `${appt.venue_name}, ${appt.venue_address} ${appt.venue_postcode || ''}`], ['Doctor', appt.doctor_name], ['Status', appt.status], ['Booked by', appt.booked_by]]} />
                {appt.status === 'booked' && <div className="mt-4 flex flex-wrap gap-2">
                  <form action={A.adminAttendanceAction}><input type="hidden" name="case_id" value={c.id} /><SubmitButton className="btn btn-sm" name="outcome" value="attended">Mark attended</SubmitButton></form>
                  <form action={A.adminAttendanceAction}><input type="hidden" name="case_id" value={c.id} /><SubmitButton className="btn btn-sm" name="outcome" value="dna" confirm="Record a DNA? A fee is charged and a rebooking link sent.">Record DNA</SubmitButton></form>
                  <form action={A.adminCancelApptAction} className="flex gap-1"><input type="hidden" name="case_id" value={c.id} /><input name="reason" placeholder="Reason" className="input py-1 text-xs" /><SubmitButton className="btn btn-sm" confirm="Cancel the appointment?">Cancel</SubmitButton></form>
                </div>}
              </> : <Empty>No appointment booked.</Empty>}
            </Card>
            <Card title="Patient link and consent">
              <KV rows={[['Link status', link ? (link.locked ? 'Locked (too many DOB attempts)' : link.expires_at < nowUtc() ? 'Expired' : 'Active') : 'No link sent'], ['Link sent', link ? fmtUtc(link.created_at) : '—'], ['Last opened', link?.last_used_at ? fmtUtc(link.last_used_at) : 'Not yet'],
                ['Booking reminders sent', String(c.booking_reminders_sent)], ['Consent', consent ? `Signed ${fmtUtc(consent.signed_at)} by ${consent.signed_name} (v${consent.wording_version})` : 'Not signed']]} />
              <div className="mt-4 flex flex-wrap gap-2">
                {consent && <a className="btn btn-sm" href={appPath(`/api/files/${consent.pdf_file_id}?inline=1`)} target="_blank">View consent PDF</a>}
                {!['awaiting_allocation', 'offered', 'cancelled', 'closed'].includes(c.status) && <form action={A.resendLinkAction}><input type="hidden" name="case_id" value={c.id} /><SubmitButton className="btn btn-sm">Send a new patient link</SubmitButton></form>}
              </div>
            </Card>
          </div>
          <Card title="Book on the claimant's behalf (phone booking)">
            {!['awaiting_booking', 'booked', 'dna'].includes(c.status) ? <Empty>Booking is available once a doctor has accepted the case.</Empty> : <AdminSlotPicker caseId={c.id} />}
          </Card>
        </div>
      )}

      {tab === 'consultation' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Questionnaire"><QuestionnaireView caseId={c.id} specialtyId={c.specialty_id} /></Card>
            <Card title="Examination findings"><ExamView caseId={c.id} specialtyId={c.specialty_id} /></Card>
          </div>
          {photos.length > 0 && <Card title="Examination photos"><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{photos.map((p) => <a key={p.file_id} href={appPath(`/api/files/${p.file_id}?inline=1`)} target="_blank"><img src={appPath(`/api/files/${p.file_id}?inline=1`)} alt={p.label} className="h-32 w-full rounded-md object-cover" /></a>)}</div></Card>}
          {recs.map((r) => { const t = latestTranscript(r.id); return (
            <Card key={r.id} title={<span>{r.label} <Badge>{r.source}</Badge> <StatusBadge status={r.status} /></span>}>
              {t ? <TranscriptEditor readOnly recordingId={r.id} audioUrl={r.status === 'deleted' ? null : appPath(`/api/files/${r.file_id}?inline=1`)} segments={t.segments} speakers={t.speakers} action={async () => { 'use server'; }} /> : <Empty>No transcript yet.</Empty>}
            </Card>); })}
          {!recs.length && <Empty>No recordings.</Empty>}
        </div>
      )}

      {tab === 'report' && <ReportPanel caseId={c.id} mode="admin" sp={sp} base={`${base}?tab=report`} actions={{ qa: A.qaAction, release: A.releaseAction }} />}

      {tab === 'requests' && (
        <Card title="Post-report requests">
          {!requests.length ? <Empty>No requests.</Empty> : <div className="space-y-4">{requests.map((r) => (
            <div key={r.id} className="rounded-md border border-slate-200 p-4">
              <div className="mb-1 flex items-center justify-between"><div className="font-medium">{REQUEST_TYPES[r.type]} <StatusBadge status={r.status} /></div><div className="text-xs text-slate-500">{r.raised_by_name} · {fmtUtc(r.created_at)}</div></div>
              <p className="whitespace-pre-wrap text-sm">{r.body}</p>
              {r.fee_pence > 0 && <p className="mt-1 text-xs text-slate-500">Fee {money(r.fee_pence)}</p>}
              {r.status === 'submitted' && <RequestDecision id={r.id} type={r.type} back={`${base}?tab=requests`} />}
            </div>))}</div>}
        </Card>
      )}

      {tab === 'msg-solicitor' && <Card title={`Messages with ${c.firm_name}`}><Messages caseId={c.id} type="solicitor" user={u} send={sendMessageAction} templates /></Card>}
      {tab === 'msg-doctor' && <Card title={`Messages with ${c.doctor_name || 'the expert'}`}>{c.doctor_id ? <Messages caseId={c.id} type="doctor" user={u} send={sendMessageAction} templates /> : <Empty>No expert allocated yet.</Empty>}</Card>}

      {tab === 'finance' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Charges">
            {!charges.length ? <Empty>No charges yet. The report fee is charged when the report is released.</Empty> : <table className="tbl"><thead><tr><th>Item</th><th>Amount</th><th>Invoice</th></tr></thead><tbody>{charges.map((ch) => <tr key={ch.id}><td>{ch.description}</td><td>{money(ch.amount_pence)}</td><td>{ch.invoice_id ? <Link className="link" href={`/admin/invoices/${ch.invoice_id}`}>{ch.number}</Link> : <Badge tone="amber">Not invoiced</Badge>}</td></tr>)}</tbody></table>}
            <form action={A.addChargeAction} className="mt-4 flex flex-wrap items-end gap-2"><input type="hidden" name="case_id" value={c.id} /><Field label="Description" name="description" /><Field label="Amount (£)" name="amount" /><SubmitButton className="btn">Add charge</SubmitButton></form>
            {charges.some((ch) => !ch.invoice_id) && <form action={A.invoiceNowAction} className="mt-3"><input type="hidden" name="case_id" value={c.id} /><SubmitButton className="btn btn-sm">Invoice uninvoiced charges now</SubmitButton></form>}
          </Card>
          <div className="space-y-6">
            <Card title="Invoices">
              {!invoices.length ? <Empty>None.</Empty> : <table className="tbl"><thead><tr><th>Invoice</th><th>Total</th><th>Balance</th><th>Due</th><th>Status</th></tr></thead><tbody>{invoices.map((i) => <tr key={i.id}><td><Link className="link" href={`/admin/invoices/${i.id}`}>{i.number}</Link></td><td>{money(i.total_pence)}</td><td>{money(i.total_pence - i.paid_pence - i.credited_pence)}</td><td>{i.due_date ? fmtDate(i.due_date) : 'On settlement'}</td><td><StatusBadge status={i.status} /></td></tr>)}</tbody></table>}
              {invoices.some((i) => i.terms === 'deferred' && i.status !== 'paid') && !c.settled_at && (
                <form action={A.adminSettleAction} className="mt-4 flex items-end gap-2"><input type="hidden" name="case_id" value={c.id} /><Field label="Settlement date" name="settled" type="date" required /><SubmitButton className="btn">Mark settled</SubmitButton></form>
              )}
              {c.settled_at && <p className="mt-3 text-sm">Claim settled {fmtDate(c.settled_at)}.</p>}
            </Card>
            <Card title="Expert fees">
              {!fees.length ? <Empty>No fees recorded yet.</Empty> : <table className="tbl"><thead><tr><th>Item</th><th>Doctor</th><th>Fee</th><th>Statement</th></tr></thead><tbody>{fees.map((f, i) => <tr key={i}><td>{f.description}</td><td>{f.doctor}</td><td>{money(f.amount_pence)}</td><td>{f.number ? <>{f.number} <StatusBadge status={f.status!} /></> : '—'}</td></tr>)}</tbody></table>}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function AdminSlotPicker({ caseId }: { caseId: number }) {
  const slots = openSlotsForCase(caseId);
  if (!slots.length) return <Empty>No open slots for this doctor within the booking window. Add availability in the calendar.</Empty>;
  return (
    <form action={A.adminBookAction} className="space-y-3">
      <input type="hidden" name="case_id" value={caseId} />
      <select name="slot_id" className="input" required size={10}>
        {slots.map((s) => <option key={s.id} value={s.id}>{fmtDateTime(s.start_at)} · {s.venue_name}</option>)}
      </select>
      <SubmitButton>Book selected slot</SubmitButton>
      <p className="hint">Booking replaces any existing appointment. The claimant, solicitor and doctor are notified.</p>
    </form>
  );
}

