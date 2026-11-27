import { appPath } from '@/lib/app-path';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { all } from '@/lib/db';
import { requireSolicitor } from '@/lib/auth';
import { canViewCase, getCase, SOLICITOR_STATUS, REQUEST_TYPES } from '@/lib/cases';
import { activeAppointment } from '@/lib/booking';
import { reportsForCase, REPORT_KIND_LABEL, latestSignature } from '@/lib/reports';
import { solicitorNextStep } from '@/lib/next-step';
import { PageHeader, Card, Flash, KV, StatusBadge, Tabs, Badge, Empty } from '@/components/ui';
import SubmitButton from '@/components/SubmitButton';
import Timeline from '@/components/case/Timeline';
import Documents from '@/components/case/Documents';
import Messages from '@/components/case/Messages';
import { uploadDocumentsAction, sendMessageAction } from '@/lib/case-actions';
import { fmtDate, fmtDateTime, fmtUtc, money } from '@/lib/util';
import { raiseRequestAction, markSettledAction, toggleShareAction } from './actions';

export default async function SolicitorCase({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await requireSolicitor();
  const { id } = await params;
  const sp = await searchParams;
  const c = getCase(Number(id));
  if (!c || !canViewCase(u, c)) notFound();
  const tab = sp.tab || 'overview';
  const appt = activeAppointment(c.id);
  const released = reportsForCase(c.id).filter((r) => r.status === 'released' || r.released_version);
  const requests = all<{ id: number; type: string; body: string; status: string; fee_pence: number; created_at: string; admin_note: string | null }>('SELECT * FROM post_requests WHERE case_id = ? ORDER BY id DESC', [c.id]);
  const invoices = all<{ id: number; number: string; total_pence: number; paid_pence: number; credited_pence: number; status: string; due_date: string | null; terms: string }>(
    'SELECT DISTINCT i.* FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id WHERE l.case_id = ? ORDER BY i.id', [c.id]);
  const pendingCharges = all<{ description: string; amount_pence: number }>('SELECT * FROM charges WHERE case_id = ? AND invoice_id IS NULL', [c.id]);
  const deferredOpen = invoices.some((i) => i.terms === 'deferred' && i.status !== 'paid');
  const base = `/solicitor/cases/${c.id}`;
  return (
    <>
      <PageHeader back={{ href: '/solicitor/cases', label: 'Cases' }} title={`${c.first_name} ${c.last_name}`}
        subtitle={<span>{c.reference} · {c.specialty_name} · Your ref {c.solicitor_ref || '—'}</span>}
        actions={<StatusBadge status={c.status} label={SOLICITOR_STATUS[c.status]} />} />
      <Flash sp={sp} />
      <div className="mb-5 rounded-md border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900"><span className="font-semibold">Next step: </span>{solicitorNextStep(c)}</div>
      <Tabs base={base} active={tab} tabs={[
        { key: 'overview', label: 'Overview' }, { key: 'documents', label: 'Documents' }, { key: 'report', label: 'Report', count: released.length },
        { key: 'messages', label: 'Messages' }, { key: 'invoices', label: 'Invoices', count: invoices.length },
      ]} />
      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <Card title="Case details">
              <KV rows={[
                ['Claimant', `${c.first_name} ${c.last_name}`], ['Date of birth', fmtDate(c.dob)], ['Specialty', c.specialty_name], ['Report type', c.report_type_name],
                ['Claim type', c.claim_type], ['Date of incident', fmtDate(c.incident_date)], ['Injured side', c.injured_side], ['Turnaround', c.turnaround === 'urgent' ? 'Urgent' : 'Standard'],
                ['Fee-earner', c.fee_earner_name], ['Agreed price (ex VAT)', money(c.price_pence)], ['Expert', c.doctor_name || 'Being appointed'], ['Target appointment by', fmtDate(c.target_appointment_by)],
              ]} />
              <p className="mt-4 text-sm"><span className="font-medium">Injury: </span>{c.injury_description}</p>
            </Card>
            <Card title="Appointment">
              {appt ? <KV rows={[['Date and time', fmtDateTime(appt.start_at)], ['Venue', `${appt.venue_name}, ${appt.venue_address} ${appt.venue_postcode || ''}`], ['Expert', appt.doctor_name], ['Status', appt.status]]} />
                : <Empty>No appointment booked yet. {c.status === 'awaiting_booking' ? 'Your client has been sent a booking link.' : ''}</Empty>}
            </Card>
            {u.id === c.fee_earner_id && (
              <form action={toggleShareAction} className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-4 py-3 text-sm">
                <input type="hidden" name="case_id" value={c.id} />
                <span>{c.shared_with_firm ? 'Visible to all fee-earners at your firm.' : 'Visible only to you and your firm admin.'}</span>
                <SubmitButton className="btn btn-sm">{c.shared_with_firm ? 'Make private' : 'Share with firm'}</SubmitButton>
              </form>
            )}
          </div>
          <Card title="Progress"><Timeline caseId={c.id} solicitorView /></Card>
        </div>
      )}
      {tab === 'documents' && <Card title="Documents"><Documents caseId={c.id} solicitor upload={['cancelled', 'closed'].includes(c.status) ? undefined : uploadDocumentsAction} includePhotos={false} /></Card>}
      {tab === 'report' && (
        <div className="space-y-6">
          <Card title="Released reports">
            {!released.length ? <Empty>The report will appear here once it has been signed by the expert and released by Medicolex.</Empty> : (
              <ul className="divide-y divide-slate-100">
                {released.map((r) => {
                  const sig = latestSignature(r.id, r.released_version || undefined);
                  return (
                    <li key={r.id} className="flex items-center justify-between py-3">
                      <div><div className="font-medium">{REPORT_KIND_LABEL[r.kind]} (version {r.released_version})</div><div className="text-xs text-slate-500">Released {fmtDateTime(r.released_at)} · Integrity hash {sig?.pdf_sha256.slice(0, 16)}…</div></div>
                      {sig && <span className="flex gap-2"><a className="btn btn-sm" href={appPath(`/api/files/${sig.pdf_file_id}?inline=1`)} target="_blank">View</a><a className="btn-primary btn-sm" href={appPath(`/api/files/${sig.pdf_file_id}`)}>Download PDF</a></span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          {released.some((r) => r.kind === 'main') && !['cancelled'].includes(c.status) && (
            <Card title="Questions, amendments and further reports">
              <form action={raiseRequestAction} className="space-y-3">
                <input type="hidden" name="case_id" value={c.id} />
                <label className="block"><span className="label">Request type</span>
                  <select name="type" className="input" required>{Object.entries(REQUEST_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label className="block"><span className="label">Details</span><textarea name="body" className="input" rows={5} required placeholder="Number each question. For amendments, give the page, the current wording and the correction." /></label>
                <p className="hint">Medicolex checks each request and confirms any fee before passing it to the expert. Factual-accuracy amendments are free of charge.</p>
                <SubmitButton>Submit request</SubmitButton>
              </form>
              {requests.length > 0 && (
                <table className="tbl mt-5"><thead><tr><th>Request</th><th>Status</th><th>Fee</th><th>Raised</th></tr></thead><tbody>
                  {requests.map((r) => <tr key={r.id}><td><div className="font-medium">{REQUEST_TYPES[r.type]}</div><div className="whitespace-pre-wrap text-xs text-slate-600">{r.body}</div>{r.admin_note && <div className="mt-1 text-xs text-amber-700">Medicolex: {r.admin_note}</div>}</td><td><StatusBadge status={r.status} /></td><td>{r.fee_pence ? money(r.fee_pence) : '—'}</td><td className="text-xs">{fmtUtc(r.created_at)}</td></tr>)}
                </tbody></table>
              )}
            </Card>
          )}
        </div>
      )}
      {tab === 'messages' && <Card title="Messages with Medicolex"><Messages caseId={c.id} type="solicitor" user={u} send={sendMessageAction} /></Card>}
      {tab === 'invoices' && (
        <div className="space-y-6">
          <Card title="Invoices">
            {!invoices.length ? <Empty>No invoices yet. The invoice is raised when the report is released{pendingCharges.length ? ' (or at month end for monthly billing)' : ''}.</Empty> : (
              <table className="tbl"><thead><tr><th>Invoice</th><th>Total</th><th>Balance</th><th>Due</th><th>Status</th></tr></thead><tbody>
                {invoices.map((i) => <tr key={i.id}><td><Link className="link" href={`/solicitor/invoices/${i.id}`}>{i.number}</Link></td><td>{money(i.total_pence)}</td><td>{money(i.total_pence - i.paid_pence - i.credited_pence)}</td><td>{i.due_date ? fmtDate(i.due_date) : <Badge tone="purple">On settlement</Badge>}</td><td><StatusBadge status={i.status} /></td></tr>)}
              </tbody></table>
            )}
            {pendingCharges.length > 0 && <div className="mt-4 text-sm text-slate-600">Charges not yet invoiced: {pendingCharges.map((p) => `${p.description} (${money(p.amount_pence)})`).join(', ')}</div>}
          </Card>
          {deferredOpen && !c.settled_at && (
            <Card title="Claim settled?">
              <form action={markSettledAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="case_id" value={c.id} />
                <label className="block"><span className="label">Settlement date</span><input type="date" name="settled" className="input" required /></label>
                <SubmitButton confirm="Mark this claim as settled? Deferred invoices will fall due.">Mark claim as settled</SubmitButton>
              </form>
              <p className="hint mt-2">Deferred invoices fall due on your usual payment terms from the settlement date.</p>
            </Card>
          )}
          {c.settled_at && <p className="text-sm text-slate-600">Claim marked as settled on {fmtDate(c.settled_at)}.</p>}
        </div>
      )}
    </>
  );
}
