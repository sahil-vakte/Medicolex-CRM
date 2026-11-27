/* eslint-disable no-console */
// Seeds the SQLite database with realistic dummy data covering every stage of the case lifecycle.
// Usage: npm run reset   (wipes data/ and storage/ first)   |   npm run seed  (only if the DB is empty)
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';

// Load .env for scripts run outside Next.js
(() => {
  const p = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
})();

const RESET = process.argv.includes('--reset');
const dbFile = path.resolve(process.cwd(), process.env.DATABASE_PATH || './data/medicolex.db');
const storage = path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
if (RESET) {
  for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) if (fs.existsSync(f)) fs.unlinkSync(f);
  if (fs.existsSync(storage)) fs.rmSync(storage, { recursive: true, force: true });
}

async function main() {
  const { all, get, insert, run } = await import('../src/lib/db');
  if (get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n > 0) { console.log('Database already has data. Use `npm run reset` to start again.'); return; }
  const { DEFAULT_SETTINGS } = await import('../src/lib/settings');
  const cfg = await import('../src/lib/specialty-config');
  const { saveFile } = await import('../src/lib/storage');
  const { buildPdf } = await import('../src/lib/pdf');
  const { demoSignaturePng, demoWav } = await import('../src/lib/png');
  const { createSession } = await import('../src/lib/booking');
  const { addEvent, nextReference, targetDates, priceFor, ensureThreads, getCase } = await import('../src/lib/cases');
  const { transcribeRecording } = await import('../src/lib/transcribe');
  const { generateDraft } = await import('../src/lib/ai');
  const reports = await import('../src/lib/reports');
  const finance = await import('../src/lib/finance');
  const { addDays, todayLocal, sha256, nowLocal } = await import('../src/lib/util');

  const PW = 'Medicolex!2026';
  const hash = bcrypt.hashSync(PW, 10);
  const today = todayLocal();
  const d = (offset: number) => addDays(today, offset);
  const utcAgo = (days: number) => `${d(-days)} 10:00:00`;

  // ---------- Settings ----------
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) run('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, v]);

  // ---------- Specialties, report types, prices ----------
  const se = insert(`INSERT INTO specialties (code, name, slot_minutes, buffer_minutes, report_template, exam_schema, questionnaire_schema, qa_checklist) VALUES (?,?,?,?,?,?,?,?)`,
    ['SE', 'Shoulder & Elbow', 45, 15, JSON.stringify(cfg.SE_TEMPLATE), JSON.stringify(cfg.SE_EXAM), JSON.stringify(cfg.SE_QUESTIONNAIRE), JSON.stringify(cfg.SE_QA)]);
  const hw = insert(`INSERT INTO specialties (code, name, slot_minutes, buffer_minutes, report_template, exam_schema, questionnaire_schema, qa_checklist) VALUES (?,?,?,?,?,?,?,?)`,
    ['HW', 'Hand & Wrist', 45, 15, JSON.stringify(cfg.HW_TEMPLATE), JSON.stringify(cfg.HW_EXAM), JSON.stringify(cfg.HW_QUESTIONNAIRE), JSON.stringify(cfg.HW_QA)]);
  const rt: Record<string, number> = {};
  for (const [sid, code] of [[se, 'SE'], [hw, 'HW']] as const) {
    rt[`${code}_full`] = insert('INSERT INTO report_types (specialty_id, name) VALUES (?,?)', [sid, 'Full condition and prognosis report']);
    rt[`${code}_short`] = insert('INSERT INTO report_types (specialty_id, name) VALUES (?,?)', [sid, 'Short-form report (minor injury)']);
    rt[`${code}_records`] = insert('INSERT INTO report_types (specialty_id, name) VALUES (?,?)', [sid, 'Records-only report (no examination)']);
    const base = code === 'SE' ? 85000 : 90000;
    insert('INSERT INTO price_items (specialty_id, item, report_type_id, label, amount_pence) VALUES (?,?,?,?,?)', [sid, 'report', rt[`${code}_full`], 'Full condition and prognosis report', base]);
    insert('INSERT INTO price_items (specialty_id, item, report_type_id, label, amount_pence) VALUES (?,?,?,?,?)', [sid, 'report', rt[`${code}_short`], 'Short-form report', base - 30000]);
    insert('INSERT INTO price_items (specialty_id, item, report_type_id, label, amount_pence) VALUES (?,?,?,?,?)', [sid, 'report', rt[`${code}_records`], 'Records-only report', base - 20000]);
    for (const [item, label, amt] of [['urgent', 'Urgent turnaround surcharge', 25000], ['dna', 'Did-not-attend fee', 15000], ['part35', 'Part 35 written questions', 15000], ['addendum', 'Addendum report', 30000], ['reexam', 'Re-examination', 45000], ['amendment', 'Factual-accuracy amendment', 0]] as const)
      insert('INSERT INTO price_items (specialty_id, item, label, amount_pence) VALUES (?,?,?,?)', [sid, item, label, amt]);
  }

  // ---------- Venues ----------
  const vLei = insert('INSERT INTO venues (name, address, postcode) VALUES (?,?,?)', ['Leicester – Grove Medical Suites', '12 Grove Road, Leicester', 'LE1 6TE']);
  const vDer = insert('INSERT INTO venues (name, address, postcode) VALUES (?,?,?)', ['Derby – Riverside Clinic Rooms', '48 Friar Gate, Derby', 'DE1 1DA']);
  const vRug = insert('INSERT INTO venues (name, address, postcode) VALUES (?,?,?)', ['Rugby – Clifton Consulting Rooms', '7 Clifton Road, Rugby', 'CV21 3PU']);

  // ---------- Staff ----------
  const admin = insert(`INSERT INTO users (email, password_hash, name, phone, role) VALUES (?,?,?,?, 'super_admin')`, ['admin@medicolex.co.uk', hash, 'AB (Medicolex Admin)', '07700900001']);

  // ---------- Firms ----------
  const firms = [
    { name: 'Harlow & Co Solicitors', sra: '612345', addr: '3 New Walk, Leicester', pc: 'LE1 7EA', terms: 'on_delivery', mode: 'per_report' },
    { name: 'Midlands Injury Law LLP', sra: '598712', addr: '22 Iron Gate, Derby', pc: 'DE1 3GP', terms: 'deferred', mode: 'per_report' },
    { name: 'Rugby Claims Partners', sra: '634020', addr: '15 Regent Street, Rugby', pc: 'CV21 2PE', terms: 'on_delivery', mode: 'monthly' },
  ];
  const firmIds: number[] = [];
  for (const f of firms) firmIds.push(insert(`INSERT INTO firms (name, sra_number, address, postcode, phone, billing_name, billing_email, payment_terms, payment_days, invoice_mode, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?, 'approved', ?)`,
    [f.name, f.sra, f.addr, f.pc, '0116 000 0100', 'Accounts team', `accounts@${f.name.split(' ')[0].toLowerCase()}.example.co.uk`, f.terms, 30, f.mode, utcAgo(200)]));
  const pendingFirm = insert(`INSERT INTO firms (name, sra_number, address, postcode, phone, billing_name, billing_email, status) VALUES (?,?,?,?,?,?,?, 'pending')`,
    ['Northgate Legal Ltd', '640981', '9 Northgate Street, Leicester', 'LE3 5BY', '0116 000 0200', 'Priya Shah', 'accounts@northgate.example.co.uk']);
  // firm-specific price override: Harlow gets a negotiated SE full report price
  const sePrice = get<{ id: number }>('SELECT id FROM price_items WHERE specialty_id = ? AND item = ? AND report_type_id = ?', [se, 'report', rt.SE_full])!;
  insert('INSERT INTO firm_prices (firm_id, price_item_id, amount_pence) VALUES (?,?,?)', [firmIds[0], sePrice.id, 80000]);

  const user = (email: string, name: string, role: string, firmId: number | null, phone = '07700900100', status = 'active') =>
    insert('INSERT INTO users (email, password_hash, name, phone, role, firm_id, status) VALUES (?,?,?,?,?,?,?)', [email, hash, name, phone, role, firmId, status]);
  const sarah = user('sarah.patel@harlowlegal.co.uk', 'Sarah Patel', 'firm_admin', firmIds[0], '07700900111');
  const james = user('james.wright@harlowlegal.co.uk', 'James Wright', 'fee_earner', firmIds[0], '07700900112');
  const emma = user('emma.clarke@midlandsinjury.co.uk', 'Emma Clarke', 'firm_admin', firmIds[1], '07700900121');
  const tom = user('tom.baker@midlandsinjury.co.uk', 'Tom Baker', 'fee_earner', firmIds[1], '07700900122');
  const olivia = user('olivia.hughes@rugbyclaims.co.uk', 'Olivia Hughes', 'firm_admin', firmIds[2], '07700900131');
  user('priya.shah@northgate.example.co.uk', 'Priya Shah', 'firm_admin', pendingFirm, '07700900141', 'disabled');

  // ---------- Doctors ----------
  const doctors = [
    { email: 'anand.mehta@medicolex-experts.co.uk', name: 'Anand Mehta', title: 'Mr', gmc: '6123456', q: 'MBBS, FRCS (Tr & Orth)', specs: [se], venues: [vLei, vRug], ind: d(240), bio: 'Consultant orthopaedic surgeon specialising in shoulder and elbow surgery, with 15 years of consultant practice.' },
    { email: 'claire.thompson@medicolex-experts.co.uk', name: 'Claire Thompson', title: 'Ms', gmc: '6234567', q: 'MBChB, MSc, FRCS (Tr & Orth)', specs: [se], venues: [vDer], ind: d(21), bio: 'Consultant upper-limb surgeon with an interest in sports injuries of the shoulder.' },
    { email: 'rohan.iyer@medicolex-experts.co.uk', name: 'Rohan Iyer', title: 'Mr', gmc: '6345678', q: 'MBBS, FRCS (Plast), Dip Hand Surg', specs: [hw], venues: [vLei, vDer], ind: d(300), bio: 'Consultant hand and wrist surgeon (plastic surgery background) with extensive experience of tendon and nerve injury.' },
    { email: 'sophie.bennett@medicolex-experts.co.uk', name: 'Sophie Bennett', title: 'Miss', gmc: '6456789', q: 'BM BS, FRCS (Tr & Orth), EBHS Dip', specs: [hw], venues: [vRug, vLei], ind: d(180), bio: 'Consultant orthopaedic hand surgeon. Fellowship-trained in wrist arthroscopy.' },
    { email: 'david.okafor@medicolex-experts.co.uk', name: 'David Okafor', title: 'Mr', gmc: '6567890', q: 'MBBS, MD, FRCS (Tr & Orth)', specs: [se, hw], venues: [vLei, vDer, vRug], ind: d(400), bio: 'Consultant upper-limb surgeon covering shoulder, elbow, hand and wrist.' },
  ];
  const doc: Record<string, number> = {};
  for (const [i, x] of doctors.entries()) {
    const id = user(x.email, x.name, 'doctor', null, `0770090020${i}`);
    doc[x.name.split(' ')[1].toLowerCase()] = id;
    const sig = saveFile(demoSignaturePng(i + 1), `signature-${x.name.replace(/\s/g, '-')}.png`, 'image/png', id);
    insert(`INSERT INTO doctors (user_id, title, gmc_number, qualifications, ml_training, indemnity_provider, indemnity_expiry, signature_file_id, bank_name, bank_sort_code, bank_account, bio) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, x.title, x.gmc, x.q, 'Bond Solon Expert Witness Certificate (Civil)', 'Medical Defence Union', x.ind, sig.id, 'Barclays', '20-00-00', '1234567' + i, x.bio]);
    for (const s of x.specs) insert('INSERT INTO doctor_specialties VALUES (?,?)', [id, s]);
    for (const v of x.venues) insert('INSERT INTO doctor_venues VALUES (?,?)', [id, v]);
    for (const s of x.specs) for (const [item, amt] of [['report', 45000], ['part35', 9000], ['addendum', 18000], ['reexam', 27000], ['dna', 5000]] as const)
      insert('INSERT INTO doctor_fee_rates VALUES (?,?,?,?)', [id, s, item, amt]);
    const indPdf = await buildPdf({ title: 'Certificate of indemnity', subtitle: `${x.title} ${x.name}`, footerRef: 'MDU', company: 'Medical Defence Union (demo)', legalLine: 'Demo document' }, [{ type: 'para', text: `This certifies that ${x.title} ${x.name} holds medical indemnity until ${x.ind}. Demonstration document only.` }]);
    const f = saveFile(indPdf, `indemnity-${x.name.replace(/\s/g, '-')}.pdf`, 'application/pdf', id);
    insert('INSERT INTO doctor_documents (doctor_id, doc_type, label, file_id, expiry_date) VALUES (?,?,?,?,?)', [id, 'indemnity', 'Indemnity certificate', f.id, x.ind]);
  }

  // ---------- Availability: weekday sessions for the next 6 weeks plus past sessions ----------
  const pattern: [string, number, number[]][] = [ // doctor, venue, weekdays (1=Mon)
    ['mehta', vLei, [2, 4]], ['mehta', vRug, [5]], ['thompson', vDer, [1, 3]], ['iyer', vLei, [1]], ['iyer', vDer, [4]],
    ['bennett', vRug, [2]], ['bennett', vLei, [5]], ['okafor', vLei, [3]], ['okafor', vDer, [2]], ['okafor', vRug, [4]],
  ];
  const specOf = (name: string) => (doctors.find((x) => x.name.split(' ')[1].toLowerCase() === name)!.specs[0]);
  for (let off = 1; off <= 42; off++) {
    const date = d(off);
    const wd = new Date(date + 'T12:00:00Z').getUTCDay();
    for (const [dn, v, days] of pattern) if (days.includes(wd)) createSession(doc[dn], v, date, '09:00', '13:00', specOf(dn), admin);
  }

  // ---------- Helpers to build cases ----------
  const demoDoc = async (title: string, ref: string, paras: string[], pages = 1) => {
    const blocks: any[] = [];
    for (let p = 0; p < pages; p++) { for (const t of paras) blocks.push({ type: 'para', text: t }); if (pages > 1) blocks.push({ type: 'spacer', h: 520 }); }
    return buildPdf({ title, subtitle: `Re: ${ref}`, footerRef: ref, company: 'Demo source document', legalLine: 'Dummy data for testing – not a real record' }, blocks);
  };
  const claimants = [
    ['Daniel', 'Hughes', '1984-03-12', 'Warehouse operative', 'Right'], ['Aisha', 'Khan', '1991-07-25', 'Care assistant', 'Right'], ['Mark', 'Robinson', '1976-11-02', 'Electrician', 'Left'],
    ['Sophie', 'Turner', '1988-01-19', 'Primary school teacher', 'Right'], ['Gurpreet', 'Singh', '1969-05-30', 'Delivery driver', 'Right'], ['Laura', 'Evans', '1995-09-08', 'Retail assistant', 'Left'],
    ['Peter', 'Walsh', '1958-12-14', 'Retired engineer', 'Right'], ['Chloe', 'Martin', '2001-04-03', 'Student nurse', 'Right'], ['Imran', 'Patel', '1980-08-21', 'Chef', 'Right'],
    ['Rebecca', 'Lewis', '1972-02-27', 'Office manager', 'Right'], ['Kieran', 'O’Brien', '1987-06-16', 'Scaffolder', 'Right'], ['Fatima', 'Begum', '1993-10-11', 'Pharmacy technician', 'Right'],
    ['Stuart', 'Campbell', '1965-03-05', 'Bus driver', 'Left'], ['Hannah', 'Wood', '1990-12-01', 'Physiotherapy assistant', 'Right'], ['Tomasz', 'Nowak', '1983-07-07', 'Factory machinist', 'Right'],
    ['Grace', 'Adeyemi', '1979-04-18', 'Social worker', 'Right'], ['Liam', 'Cooper', '1998-09-29', 'Apprentice joiner', 'Right'], ['Margaret', 'Hall', '1954-01-22', 'Retired cleaner', 'Right'],
    ['Ravi', 'Sharma', '1986-11-13', 'IT engineer', 'Right'], ['Emily', 'Brooks', '1994-05-05', 'Hairdresser', 'Right'], ['Nathan', 'Price', '1977-08-08', 'Plumber', 'Right'], ['Zara', 'Ali', '1999-02-14', 'Barista', 'Left'],
  ];
  let ci = 0;
  type Spec = { spec: number; code: 'SE' | 'HW'; firm: number; feeEarner: number; turnaround?: 'standard' | 'urgent'; daysAgo: number; side?: string; claimType?: string; incidentType?: string; desc: string; report?: string };
  const caseIds: Record<string, number> = {};
  const tokens: { label: string; ref: string; token: string; dob: string; name: string }[] = [];

  async function newCase(key: string, s: Spec) {
    const [fn, ln, dob, occ, dom] = claimants[ci++ % claimants.length];
    const cl = insert('INSERT INTO claimants (first_name, last_name, dob, address, postcode, phone, email, nhs_number, hand_dominance, occupation) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [fn, ln, dob, `${10 + ci} Example Street, Leicester`, 'LE2 1AB', `0770090${String(3000 + ci)}`, `${fn.toLowerCase()}.${ln.toLowerCase().replace(/[^a-z]/g, '')}@example.com`, ci % 3 ? `485 777 ${String(3000 + ci)}` : null, dom, occ]);
    const turnaround = s.turnaround || 'standard';
    const submitted = d(-s.daysAgo);
    const t = targetDates(turnaround, submitted);
    const reportType = rt[`${s.code}_${s.report || 'full'}`];
    const ref = nextReference(s.code);
    const price = priceFor(s.firm, s.spec, 'report', reportType).amount + (turnaround === 'urgent' ? priceFor(s.firm, s.spec, 'urgent').amount : 0);
    const id = insert(`INSERT INTO cases (reference, specialty_id, firm_id, fee_earner_id, claimant_id, solicitor_ref, incident_date, incident_type, claim_type, injured_side, injury_description, report_type_id, turnaround, special_requirements, status, price_pence, target_appointment_by, target_release_by, submitted_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'awaiting_allocation', ?,?,?,?,?)`,
      [ref, s.spec, s.firm, s.feeEarner, cl, `PI/${ln.toUpperCase().replace(/[^A-Z]/g, '')}/${1000 + ci}`, d(-s.daysAgo - 120), s.incidentType || (s.code === 'HW' ? 'Machinery' : 'Fall'),
        s.claimType || 'Employer liability (workplace accident)', s.side || 'Right', s.desc, reportType, turnaround, ci % 4 === 0 ? 'Ground-floor room please; claimant uses a walking stick.' : null, price, t.appointment, t.release, `${submitted} 09:30:00`, `${submitted} 09:30:00`]);
    ensureThreads(id);
    const loi = await demoDoc('Letter of instruction', ref, [
      `Dear Medicolex,`, `We act for ${fn} ${ln} (date of birth ${dob}) in respect of a claim for personal injury arising from an incident on ${d(-s.daysAgo - 120)}.`,
      `Please arrange for a suitably qualified ${s.code === 'HW' ? 'hand and wrist' : 'shoulder and elbow'} expert to examine our client and prepare a report complying with CPR Part 35, addressing:`,
      `1. The nature and extent of the injuries sustained.\n2. Whether the injuries were caused by the index incident.\n3. The prognosis, including any permanent symptoms.\n4. Any further treatment needed and its likely cost.\n5. The effect on our client's work and daily activities.`,
      `Our client's account: ${s.desc}`, `Yours faithfully,\n${firms[firmIds.indexOf(s.firm)]?.name || 'Solicitors'}`]);
    const add = (buf: Buffer, name: string, type: string, label: string, pages: number) => {
      const f = saveFile(buf, name, 'application/pdf', s.feeEarner);
      insert('INSERT INTO case_documents (case_id, file_id, doc_type, label, page_count, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?)', [id, f.id, type, label, pages, s.feeEarner, `${submitted} 09:31:00`]);
    };
    add(loi, `${ref}-letter-of-instruction.pdf`, 'instruction', 'Letter of instruction', 1);
    add(await demoDoc('GP records', ref, [`Extract of GP records for ${fn} ${ln}.`, `${d(-s.daysAgo - 118)}: Seen after injury at work. ${s.code === 'HW' ? 'Swollen wrist, reduced grip. Referred for X-ray.' : 'Painful shoulder, reduced abduction. Analgesia and physio referral.'}`, `${d(-s.daysAgo - 90)}: Review. Ongoing symptoms. Fit note issued for 4 weeks.`, `No previous entries relating to the ${s.code === 'HW' ? 'hand or wrist' : 'shoulder or elbow'}.`], 3), `${ref}-gp-records.pdf`, 'gp_notes', 'GP records', 3);
    add(await demoDoc('Hospital records', ref, [`Emergency department attendance ${d(-s.daysAgo - 120)}.`, s.code === 'HW' ? 'X-ray: undisplaced distal radius fracture. Backslab applied. Fracture clinic follow-up.' : 'X-ray: no fracture. Soft-tissue injury of the shoulder. Sling and analgesia.', 'Fracture clinic 2 weeks: progressing. Physiotherapy referral.'], 2), `${ref}-hospital-records.pdf`, 'medical_records', 'Hospital records', 2);
    if (s.code === 'HW' && ci % 2 === 0) add(await demoDoc('Nerve conduction study', ref, ['Median nerve conduction across the wrist: mildly prolonged distal motor latency on the affected side. Ulnar normal.', 'Impression: mild carpal tunnel syndrome.']), `${ref}-ncs.pdf`, 'ncs', 'Nerve conduction study', 1);
    insert('INSERT INTO case_events (case_id, user_id, actor, type, message, created_at) VALUES (?,?,?,?,?,?)', [id, s.feeEarner, null, 'submitted', `Instruction received (${s.code === 'HW' ? 'Hand & Wrist' : 'Shoulder & Elbow'}, ${turnaround}).`, `${submitted} 09:30:00`]);
    caseIds[key] = id;
    return id;
  }

  async function allocate(caseId: number, doctorId: number, accept: boolean, daysAgo: number) {
    const sent = `${d(-daysAgo)} 11:00:00`;
    insert(`INSERT INTO offers (case_id, doctor_id, sent_at, expires_at, status, conflict_json, responded_at) VALUES (?,?,?,?,?,?,?)`,
      [caseId, doctorId, sent, accept ? `${d(-daysAgo + 1)} 11:00:00` : `${d(1)} 11:00:00`, accept ? 'accepted' : 'pending',
        accept ? JSON.stringify({ no_treating: true, no_link_parties: true, no_other: true, notes: '' }) : null, accept ? `${d(-daysAgo)} 15:00:00` : null]);
    run('UPDATE cases SET doctor_id = ?, status = ?, accepted_at = ? WHERE id = ?', [doctorId, accept ? 'awaiting_booking' : 'offered', accept ? `${d(-daysAgo)}T15:00` : null, caseId]);
    const dn = get<{ name: string }>('SELECT name FROM users WHERE id = ?', [doctorId])!.name;
    insert('INSERT INTO case_events (case_id, actor, type, message, visible_to_solicitor, created_at) VALUES (?,?,?,?,0,?)', [caseId, 'Medicolex', 'offer', `Case offered to ${dn}.`, sent]);
    if (accept) insert('INSERT INTO case_events (case_id, actor, type, message, created_at) VALUES (?,?,?,?,?)', [caseId, dn, 'accepted', `Expert appointed: ${dn}. Conflict-of-interest declaration completed.`, `${d(-daysAgo)} 15:00:00`]);
    if (accept) {
      const c = getCase(caseId)!;
      const token = `demo-${c.reference.toLowerCase()}`;
      insert('INSERT INTO magic_links (case_id, token_hash, expires_at) VALUES (?,?,?)', [caseId, sha256(token), `${d(14)} 23:59:00`]);
      tokens.push({ label: '', ref: c.reference, token, dob: c.dob, name: `${c.first_name} ${c.last_name}` });
    }
  }

  async function consent(caseId: number) {
    const c = getCase(caseId)!;
    const sig = saveFile(demoSignaturePng(caseId % 7 + 3), `consent-signature-${c.reference}.png`, 'image/png', null);
    const wording = DEFAULT_SETTINGS.consent_wording;
    const pdf = await buildPdf({ title: 'Patient consent', subtitle: `${c.first_name} ${c.last_name} · ${c.reference}`, footerRef: c.reference, company: 'Medicolex', legalLine: 'Medicolex is a trading name of ARANATH MEDICOLEGAL LIMITED' },
      [{ type: 'para', text: wording }, { type: 'image', png: demoSignaturePng(caseId % 7 + 3), width: 160 }, { type: 'para', text: `Signed: ${c.first_name} ${c.last_name}\nDate: ${today}` }]);
    const pf = saveFile(pdf, `${c.reference}-consent.pdf`, 'application/pdf', null);
    insert('INSERT INTO consents (case_id, wording_version, wording_text, items_json, signed_name, signature_file_id, pdf_file_id, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)',
      [caseId, DEFAULT_SETTINGS.consent_version, wording, JSON.stringify({ examination: true, recording: true, ai: true, photos: true, sharing: true }), `${c.first_name} ${c.last_name}`, sig.id, pf.id, '127.0.0.1', 'Seed']);
    insert('INSERT INTO case_events (case_id, actor, type, message) VALUES (?,?,?,?)', [caseId, 'Claimant', 'consent', 'Claimant signed the consent form.']);
  }

  function questionnaire(caseId: number, code: 'SE' | 'HW') {
    const c = getCase(caseId)!;
    const a: Record<string, string> = {
      occupation: c.occupation || 'Employee', dominance: c.hand_dominance || 'Right', time_off: '6 weeks, then light duties for 4 weeks',
      treatment: code === 'HW' ? 'A&E on the day, wrist X-ray, plaster backslab for 6 weeks, then 10 sessions of hand therapy.' : 'GP, then physiotherapy (8 sessions). One steroid injection into the shoulder at 4 months.',
      pmh: 'Nothing relevant. No previous injury to this area.', medication: 'Paracetamol and ibuprofen when needed.', pain_now: code === 'HW' ? '4' : '5',
      daily_life: code === 'HW' ? 'Difficulty opening jars, carrying shopping and doing up buttons. Gave up playing guitar.' : 'Struggle to reach high cupboards, hang washing and sleep on the affected side.',
      help: 'Partner helps with heavy housework, about 3 hours a week.',
    };
    if (code === 'SE') Object.assign(a, { se_overhead: 'Yes', se_night: 'Yes, wakes 2–3 times a night; cannot lie on that side.', se_dress: 'Slow putting on a coat; needs help with hair washing.', se_carry: 'Yes' });
    else Object.assign(a, { hw_grip: 'Yes', hw_numb: 'Tingling in thumb, index and middle fingers at night.', hw_cold: 'Yes', hw_write: 'Yes', hw_fine: 'Buttons and coins are difficult.' });
    insert('INSERT INTO questionnaires (case_id, answers_json) VALUES (?,?)', [caseId, JSON.stringify(a)]);
    insert('INSERT INTO case_events (case_id, actor, type, message) VALUES (?,?,?,?)', [caseId, 'Claimant', 'questionnaire', 'Claimant completed the pre-consultation questionnaire.']);
  }

  function book(caseId: number, dayOffset: number, time: string, venueId: number, status: 'booked' | 'attended' | 'dna' = 'booked') {
    const c = getCase(caseId)!;
    const date = d(dayOffset);
    let slot = get<{ id: number; start_at: string; end_at: string }>(`SELECT * FROM slots WHERE doctor_id = ? AND venue_id = ? AND start_at = ? AND status = 'open'`, [c.doctor_id, venueId, `${date}T${time}`]);
    if (!slot) {
      createSession(c.doctor_id!, venueId, date, time, addMin(time, 45), c.specialty_id, admin);
      slot = get(`SELECT * FROM slots WHERE doctor_id = ? AND venue_id = ? AND start_at = ?`, [c.doctor_id, venueId, `${date}T${time}`])!;
    }
    run(`UPDATE slots SET status = 'booked' WHERE id = ?`, [slot.id]);
    insert('INSERT INTO appointments (case_id, slot_id, doctor_id, venue_id, start_at, end_at, status, booked_by, reminder72_sent, reminder24_sent) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [caseId, slot.id, c.doctor_id, venueId, slot.start_at, slot.end_at, status, ci % 2 ? 'patient' : 'admin', dayOffset < 0 ? 1 : 0, dayOffset < 0 ? 1 : 0]);
    run('UPDATE cases SET status = ? WHERE id = ?', [status === 'attended' ? 'attended' : status === 'dna' ? 'dna' : 'booked', caseId]);
    if (status === 'attended') run('UPDATE cases SET attended_at = ? WHERE id = ?', [`${date}T${time}`, caseId]);
    const v = get<{ name: string }>('SELECT name FROM venues WHERE id = ?', [venueId])!;
    insert('INSERT INTO case_events (case_id, actor, type, message) VALUES (?,?,?,?)', [caseId, 'Claimant', 'booking', `Appointment booked for ${date} ${time} at ${v.name}.`]);
    if (status === 'attended') insert('INSERT INTO case_events (case_id, actor, type, message) VALUES (?,?,?,?)', [caseId, 'Expert', 'attendance', 'Claimant attended the examination.']);
  }
  function addMin(t: string, m: number) { const [h, mm] = t.split(':').map(Number); const tot = h * 60 + mm + m; return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`; }

  function exam(caseId: number, code: 'SE' | 'HW', doctorId: number) {
    const data: Record<string, string> = code === 'SE' ? {
      inspection_r: 'Mild wasting of supraspinatus fossa', inspection_l: 'Normal', scars_r: 'None', scars_l: 'None',
      sh_flexion_r: '130', sh_flexion_l: '175', sh_abduction_r: '110', sh_abduction_l: '175', sh_ext_rot_r: '35', sh_ext_rot_l: '60', sh_int_rot_r: 'L3', sh_int_rot_l: 'T8',
      el_flex_r: '140', el_flex_l: '145', el_ext_r: '0', el_ext_l: '0', el_pron_r: '80', el_pron_l: '80', el_sup_r: '85', el_sup_l: '85',
      power_r: '4', power_l: '5', impingement_r: 'Positive', impingement_l: 'Negative', cuff_r: 'Positive', cuff_l: 'Negative', instability_r: 'Negative', instability_l: 'Negative', elbow_tests_r: 'Negative', elbow_tests_l: 'Negative',
      neuro: 'Neurologically intact in both upper limbs.',
    } : {
      inspection_r: 'Mild swelling over distal radius', inspection_l: 'Normal', scars_r: 'None', scars_l: 'None', hand_diagram_r: 'Radial side of wrist, thenar eminence', hand_diagram_l: '—',
      wr_ext_r: '50', wr_ext_l: '70', wr_flex_r: '45', wr_flex_l: '70', wr_rad_r: '15', wr_rad_l: '20', wr_uln_r: '25', wr_uln_l: '35', wr_pron_r: '75', wr_pron_l: '85', wr_sup_r: '70', wr_sup_l: '85',
      thumb_r: 'Full', thumb_l: 'Full', index_r: 'Full', index_l: 'Full', middle_r: 'Full', middle_l: 'Full', ring_r: 'Full', ring_l: 'Full', little_r: 'Full', little_l: 'Full',
      grip_r: '22', grip_l: '36', key_pinch_r: '6', key_pinch_l: '9', tip_pinch_r: '4', tip_pinch_l: '6', two_point_r: '6', two_point_l: '4',
      sensation_r: 'Reduced light touch, median distribution', sensation_l: 'Normal', tinel_r: 'Positive', tinel_l: 'Negative', phalen_r: 'Positive', phalen_l: 'Negative',
      tendons_r: 'Intact', tendons_l: 'Intact', stability_r: 'Stable DRUJ and scapholunate', stability_l: 'Stable',
    };
    insert('INSERT INTO exam_records (case_id, data_json, remarks, author_id) VALUES (?,?,?,?)', [caseId, JSON.stringify(data), 'Claimant cooperative; findings consistent throughout. No signs of exaggeration.', doctorId]);
  }

  async function recording(caseId: number, label: string, doctorId: number) {
    const f = saveFile(demoWav(4), `${label.toLowerCase().replace(/\s/g, '-')}.wav`, 'audio/wav', doctorId);
    const appt = get<{ id: number }>('SELECT id FROM appointments WHERE case_id = ? ORDER BY id DESC LIMIT 1', [caseId]);
    const id = insert('INSERT INTO recordings (case_id, appointment_id, file_id, label, duration_sec, source, created_by) VALUES (?,?,?,?,?,?,?)', [caseId, appt?.id ?? null, f.id, label, 2280, label.includes('Dictation') ? 'upload' : 'live', doctorId]);
    await transcribeRecording(id);
  }

  const FINAL: Record<string, Record<string, string>> = {
    SE: {
      records: 'GP records [S2] confirm attendance two days after the incident with right shoulder pain and no previous shoulder complaints. Hospital records [S3] show a normal X-ray and a diagnosis of soft-tissue injury. Physiotherapy was arranged at two weeks.',
      diagnosis: 'On the balance of probabilities, the claimant sustained a rotator cuff strain with secondary subacromial impingement of the right shoulder.',
      causation: 'The mechanism described is consistent with the injury. There is no record of previous shoulder symptoms. On the balance of probabilities, the injury was caused by the index incident.',
      prognosis: 'I expect further improvement over the next 6 to 9 months with a home exercise programme. I anticipate mild residual stiffness and aching with overhead activity in the long term. The risk of osteoarthritis is not increased.',
      recommendations: 'A further course of 6 sessions of physiotherapy (approximately £360). If symptoms persist at 6 months, an ultrasound-guided subacromial injection (approximately £450).',
      other_experts: 'No other expert evidence is required.',
      summary: 'Right rotator cuff strain with impingement, caused by the index incident. Expected substantial recovery within 9 months, with minor permanent symptoms on overhead activity.',
    },
    HW: {
      records: 'Hospital records [S3] confirm an undisplaced distal radius fracture treated in a backslab. GP records [S2] show no previous wrist complaints. The nerve conduction study, where provided, shows mild median nerve compression.',
      diagnosis: 'On the balance of probabilities, the claimant sustained an undisplaced distal radius fracture of the right wrist, complicated by mild post-traumatic carpal tunnel syndrome.',
      causation: 'The fracture was caused by the index incident. The carpal tunnel symptoms began after the fracture and, on the balance of probabilities, were brought on by it.',
      prognosis: 'The fracture has united. I expect grip strength to improve over 12 months but to remain about 15% below the other side. Carpal tunnel symptoms are likely to resolve with treatment. There is a small (under 5%) increased risk of wrist osteoarthritis.',
      recommendations: 'Night splints and hand therapy (approximately £500). If symptoms persist, carpal tunnel decompression (approximately £2,200 privately).',
      other_experts: 'No other expert evidence is required.',
      summary: 'Undisplaced right distal radius fracture with post-traumatic carpal tunnel syndrome, caused by the index incident. Good recovery expected with a small permanent loss of grip strength.',
    },
  };
  function finalise(sections: Record<string, string>, code: 'SE' | 'HW') {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(sections)) out[k] = FINAL[code][k] ?? v.replace(/\[Doctor to confirm\]( who else was present\.)?/g, (m, p) => (p ? 'The claimant attended alone.' : 'Confirmed.')).replace(/Confirmed\.\s*–\s*/g, '');
    return out;
  }

  async function writeReport(caseId: number, doctorId: number, code: 'SE' | 'HW', upTo: 'draft' | 'qa' | 'approved' | 'signed' | 'released') {
    const draft = await generateDraft(caseId);
    const r = reports.ensureReport(caseId);
    reports.saveVersion(r.id, draft.sections, { aiFlags: draft.aiFlags, sources: draft.sources, userId: doctorId, note: 'AI first draft' });
    if (upTo === 'draft') return r.id;
    reports.saveVersion(r.id, finalise(draft.sections, code), { userId: doctorId, note: 'Doctor edits' });
    await reports.submitForQa(r.id, doctorId, 'Expert');
    if (upTo === 'qa') return r.id;
    const checklist = Object.fromEntries([...cfg.COMMON_QA, ...(code === 'SE' ? cfg.SE_QA : cfg.HW_QA)].map((q) => [q.key, true]));
    await reports.qaDecision(r.id, 'approved', checklist, 'All checks passed.', admin, 'Medicolex QA');
    if (upTo === 'approved') return r.id;
    await reports.signReport(r.id, doctorId, demoSignaturePng(3), '127.0.0.1', 'Expert');
    if (upTo === 'signed') return r.id;
    await reports.releaseReport(r.id, admin, 'Medicolex');
    return r.id;
  }

  const SE_DESC = [
    'While lifting a 25 kg box onto a high shelf at work, the box slipped and our client felt a sudden pain in the right shoulder. Ongoing pain and stiffness.',
    'Our client slipped on a wet floor in a supermarket and fell onto an outstretched arm, injuring the shoulder and elbow.',
    'Our client was pulled by a heavy trolley at work, wrenching the shoulder. Pain on overhead activity since.',
  ];
  const HW_DESC = [
    'Our client\'s right hand was caught in an unguarded machine at work, causing a wrist fracture and ongoing numbness in the fingers.',
    'Our client tripped over a raised paving slab and fell onto an outstretched hand, fracturing the wrist.',
    'Our client cut the palm on a broken glass panel at work, with tendon and nerve involvement.',
  ];

  // ---------- Cases at every stage ----------
  // 1-2 Awaiting allocation
  await newCase('alloc_se', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: james, daysAgo: 1, desc: SE_DESC[0] });
  await newCase('alloc_hw', { spec: hw, code: 'HW', firm: firmIds[1], feeEarner: tom, daysAgo: 0, turnaround: 'urgent', desc: HW_DESC[0] });
  // 3 Offered (pending doctor response)
  const off = await newCase('offered', { spec: hw, code: 'HW', firm: firmIds[0], feeEarner: james, daysAgo: 2, desc: HW_DESC[1] });
  await allocate(off, doc.iyer, false, 0);
  // 4-5 Accepted, awaiting booking (patient link)
  const ab1 = await newCase('await_booking_se', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: sarah, daysAgo: 6, desc: SE_DESC[1] });
  await allocate(ab1, doc.mehta, true, 5);
  const ab2 = await newCase('await_booking_hw', { spec: hw, code: 'HW', firm: firmIds[2], feeEarner: olivia, daysAgo: 4, turnaround: 'urgent', desc: HW_DESC[2] });
  await allocate(ab2, doc.bennett, true, 3);
  // 6-7 Booked (future)
  const b1 = await newCase('booked_se', { spec: se, code: 'SE', firm: firmIds[1], feeEarner: tom, daysAgo: 12, desc: SE_DESC[2] });
  await allocate(b1, doc.thompson, true, 11); await consent(b1); questionnaire(b1, 'SE'); book(b1, nextWeekday(d, 1, 3), '09:00', vDer);
  const b2 = await newCase('booked_hw', { spec: hw, code: 'HW', firm: firmIds[0], feeEarner: james, daysAgo: 9, desc: HW_DESC[1] });
  await allocate(b2, doc.okafor, true, 8); await consent(b2); questionnaire(b2, 'HW'); book(b2, 1, '10:00', vLei);
  // 8 Booked yesterday – doctor needs to mark attended / DNA (also ready to record live)
  const b3 = await newCase('booked_past', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: james, daysAgo: 20, desc: SE_DESC[0] });
  await allocate(b3, doc.mehta, true, 19); await consent(b3); questionnaire(b3, 'SE'); book(b3, 0, '09:00', vLei);
  // 9 Attended, exam + recordings, ready for AI draft
  const at = await newCase('attended_hw', { spec: hw, code: 'HW', firm: firmIds[1], feeEarner: emma, daysAgo: 25, desc: HW_DESC[0] });
  await allocate(at, doc.iyer, true, 24); await consent(at); questionnaire(at, 'HW'); book(at, -2, '09:00', vLei, 'attended'); exam(at, 'HW', doc.iyer);
  await recording(at, 'Consultation with claimant', doc.iyer); await recording(at, 'Dictation – examination remarks', doc.iyer);
  // 10 Drafting (AI draft v1)
  const dr = await newCase('drafting_se', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: james, daysAgo: 28, desc: SE_DESC[1] });
  await allocate(dr, doc.mehta, true, 27); await consent(dr); questionnaire(dr, 'SE'); book(dr, -5, '10:00', vLei, 'attended'); exam(dr, 'SE', doc.mehta);
  await recording(dr, 'Consultation with claimant', doc.mehta); await writeReport(dr, doc.mehta, 'SE', 'draft');
  // 11 In QA
  const qa = await newCase('in_qa_hw', { spec: hw, code: 'HW', firm: firmIds[1], feeEarner: tom, daysAgo: 30, desc: HW_DESC[1] });
  await allocate(qa, doc.bennett, true, 29); await consent(qa); questionnaire(qa, 'HW'); book(qa, -8, '09:00', vRug, 'attended'); exam(qa, 'HW', doc.bennett);
  await recording(qa, 'Consultation with claimant', doc.bennett); await writeReport(qa, doc.bennett, 'HW', 'qa');
  // 12 Awaiting signature
  const sg = await newCase('awaiting_sig_se', { spec: se, code: 'SE', firm: firmIds[2], feeEarner: olivia, daysAgo: 33, desc: SE_DESC[2] });
  await allocate(sg, doc.okafor, true, 32); await consent(sg); questionnaire(sg, 'SE'); book(sg, -10, '11:00', vRug, 'attended'); exam(sg, 'SE', doc.okafor);
  await recording(sg, 'Consultation with claimant', doc.okafor); await writeReport(sg, doc.okafor, 'SE', 'approved');
  // 13 Signed, ready to release
  const sd = await newCase('signed_hw', { spec: hw, code: 'HW', firm: firmIds[0], feeEarner: sarah, daysAgo: 35, desc: HW_DESC[0] });
  await allocate(sd, doc.iyer, true, 34); await consent(sd); questionnaire(sd, 'HW'); book(sd, -12, '09:00', vDer, 'attended'); exam(sd, 'HW', doc.iyer);
  await recording(sd, 'Consultation with claimant', doc.iyer); await writeReport(sd, doc.iyer, 'HW', 'signed');
  // 14 Released, invoiced on delivery, unpaid and overdue
  const rl = await newCase('released_overdue', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: james, daysAgo: 80, desc: SE_DESC[0] });
  await allocate(rl, doc.mehta, true, 78); await consent(rl); questionnaire(rl, 'SE'); book(rl, -60, '09:00', vLei, 'attended'); exam(rl, 'SE', doc.mehta);
  await recording(rl, 'Consultation with claimant', doc.mehta); await writeReport(rl, doc.mehta, 'SE', 'released');
  backdateRelease(rl, 45);
  // 15 Released with deferred invoice (Midlands)
  const df = await newCase('released_deferred', { spec: hw, code: 'HW', firm: firmIds[1], feeEarner: tom, daysAgo: 70, desc: HW_DESC[2] });
  await allocate(df, doc.okafor, true, 68); await consent(df); questionnaire(df, 'HW'); book(df, -50, '09:00', vDer, 'attended'); exam(df, 'HW', doc.okafor);
  await recording(df, 'Consultation with claimant', doc.okafor); await writeReport(df, doc.okafor, 'HW', 'released');
  backdateRelease(df, 30);
  // 16 Post-report query (Part 35 questions submitted)
  const pr = await newCase('post_report', { spec: se, code: 'SE', firm: firmIds[1], feeEarner: emma, daysAgo: 65, desc: SE_DESC[1] });
  await allocate(pr, doc.thompson, true, 63); await consent(pr); questionnaire(pr, 'SE'); book(pr, -45, '09:00', vDer, 'attended'); exam(pr, 'SE', doc.thompson);
  await recording(pr, 'Consultation with claimant', doc.thompson); const prr = await writeReport(pr, doc.thompson, 'SE', 'released');
  backdateRelease(pr, 20);
  insert(`INSERT INTO post_requests (case_id, report_id, type, body, status, raised_by) VALUES (?,?,?,?,?,?)`, [pr, prr, 'part35',
    '1. Please clarify whether the claimant would have developed shoulder symptoms in any event, and if so, when.\n2. Please confirm the likely cost of the recommended injection.', 'submitted', emma]);
  run(`UPDATE cases SET status = 'post_report' WHERE id = ?`, [pr]);
  addEvent(pr, 'request', 'Part 35 written questions raised by the solicitor.', { userId: emma, actor: 'Emma Clarke' });
  // 17-18 Closed and paid
  const cl1 = await newCase('closed_bank', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: sarah, daysAgo: 120, desc: SE_DESC[2] });
  await allocate(cl1, doc.mehta, true, 118); await consent(cl1); questionnaire(cl1, 'SE'); book(cl1, -100, '09:00', vRug, 'attended'); exam(cl1, 'SE', doc.mehta);
  await recording(cl1, 'Consultation with claimant', doc.mehta); await writeReport(cl1, doc.mehta, 'SE', 'released'); backdateRelease(cl1, 85);
  const inv1 = get<{ id: number; total_pence: number }>(`SELECT i.id, i.total_pence FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id WHERE l.case_id = ?`, [cl1])!;
  await finance.recordPayment(inv1.id, inv1.total_pence, 'bank_transfer', 'HARLOW BACS 88213', admin, 'Medicolex');
  const cl2 = await newCase('closed_card', { spec: hw, code: 'HW', firm: firmIds[0], feeEarner: james, daysAgo: 110, desc: HW_DESC[1] });
  await allocate(cl2, doc.bennett, true, 108); await consent(cl2); questionnaire(cl2, 'HW'); book(cl2, -90, '09:00', vLei, 'attended'); exam(cl2, 'HW', doc.bennett);
  await recording(cl2, 'Consultation with claimant', doc.bennett); await writeReport(cl2, doc.bennett, 'HW', 'released'); backdateRelease(cl2, 70);
  const inv2 = get<{ id: number; total_pence: number }>(`SELECT i.id, i.total_pence FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id WHERE l.case_id = ?`, [cl2])!;
  await finance.recordPayment(inv2.id, inv2.total_pence, 'stripe', 'cs_test_demo_001', null, 'Stripe');
  // 19 DNA (one missed appointment)
  const dna = await newCase('dna', { spec: hw, code: 'HW', firm: firmIds[2], feeEarner: olivia, daysAgo: 18, desc: HW_DESC[2] });
  await allocate(dna, doc.bennett, true, 17); await consent(dna); questionnaire(dna, 'HW'); book(dna, -3, '09:00', vRug, 'dna');
  run('UPDATE cases SET dna_count = 1 WHERE id = ?', [dna]);
  finance.addCharge(dna, 'dna', `Did-not-attend fee (${d(-3)})`, priceFor(firmIds[2], hw, 'dna').amount);
  addEvent(dna, 'dna', `Claimant did not attend on ${d(-3)}. DNA fee applied. Rebooking link sent.`, { actor: 'Expert' });
  // 20 On hold after two DNAs
  const hold = await newCase('on_hold', { spec: se, code: 'SE', firm: firmIds[1], feeEarner: tom, daysAgo: 40, desc: SE_DESC[0] });
  await allocate(hold, doc.thompson, true, 38); await consent(hold); book(hold, -20, '09:00', vDer, 'dna'); book(hold, -6, '10:00', vDer, 'dna');
  run(`UPDATE cases SET dna_count = 2, status = 'on_hold', prev_status = 'awaiting_booking', hold_reason = '2 missed appointments' WHERE id = ?`, [hold]);
  addEvent(hold, 'hold', 'Case put on hold after 2 missed appointments.', { actor: 'System' });
  // 21 Cancelled
  const cx = await newCase('cancelled', { spec: se, code: 'SE', firm: firmIds[0], feeEarner: james, daysAgo: 15, desc: SE_DESC[1] });
  run(`UPDATE cases SET status = 'cancelled', hold_reason = 'Claim withdrawn by the solicitor' WHERE id = ?`, [cx]);
  addEvent(cx, 'cancelled', 'Case cancelled: claim withdrawn by the solicitor.', { actor: 'Medicolex' });
  // 22 Monthly-invoicing firm: released, charges waiting for month-end invoice
  const mo = await newCase('released_monthly', { spec: se, code: 'SE', firm: firmIds[2], feeEarner: olivia, daysAgo: 40, desc: SE_DESC[1] });
  await allocate(mo, doc.okafor, true, 39); await consent(mo); questionnaire(mo, 'SE'); book(mo, -25, '09:00', vRug, 'attended'); exam(mo, 'SE', doc.okafor);
  await recording(mo, 'Consultation with claimant', doc.okafor); await writeReport(mo, doc.okafor, 'SE', 'released'); backdateRelease(mo, 10);

  function backdateRelease(caseId: number, daysAgo: number) {
    run('UPDATE cases SET released_at = ? WHERE id = ?', [`${d(-daysAgo)}T16:00`, caseId]);
    run('UPDATE reports SET released_at = ? WHERE case_id = ?', [`${d(-daysAgo)}T16:00`, caseId]);
    for (const inv of all<{ id: number; terms: string; firm_id: number }>(`SELECT DISTINCT i.id, i.terms, i.firm_id FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id WHERE l.case_id = ?`, [caseId])) {
      run(`UPDATE invoices SET issue_date = ?, due_date = CASE WHEN terms = 'on_delivery' THEN ? ELSE NULL END, long_stop_date = CASE WHEN terms = 'deferred' THEN ? ELSE NULL END, created_at = ? WHERE id = ?`,
        [d(-daysAgo), d(-daysAgo + 30), addDays(d(-daysAgo), 730), `${d(-daysAgo)} 16:00:00`, inv.id]);
    }
    run(`UPDATE doctor_fee_entries SET created_at = ? WHERE case_id = ?`, [`${d(-daysAgo)} 16:00:00`, caseId]);
  }

  // ---------- A statement for last month's work (Mehta) ----------
  await finance.generateStatements(addDays(today, -120), addDays(today, -60));
  const st = get<{ id: number }>('SELECT id FROM doctor_statements ORDER BY id LIMIT 1');
  if (st) run(`UPDATE doctor_statements SET status = 'paid', paid_at = ?, payment_reference = 'BACS 551203' WHERE id = ?`, [d(-40), st.id]);

  // ---------- Messages ----------
  const msg = (caseId: number, type: 'solicitor' | 'doctor', sender: number, body: string, daysAgo: number) => {
    const t = get<{ id: number }>('SELECT id FROM threads WHERE case_id = ? AND type = ?', [caseId, type])!;
    insert('INSERT INTO messages (thread_id, sender_id, body, created_at) VALUES (?,?,?,?)', [t.id, sender, body, `${d(-daysAgo)} 10:15:00`]);
  };
  msg(ab1, 'solicitor', sarah, 'Hello, our client works shifts. Could you offer a Friday appointment if possible?', 3);
  msg(ab1, 'solicitor', admin, 'Thanks Sarah – Mr Mehta has Friday clinics in Rugby. Your client can choose one from the booking link we sent.', 2);
  msg(qa, 'doctor', doc.bennett, 'The NCS report mentions an earlier study from 2023 – do we have that?', 4);
  msg(qa, 'doctor', admin, 'I have asked the solicitor. I will upload it if they have it.', 4);
  msg(pr, 'solicitor', emma, 'We have raised Part 35 questions on the portal. The defendant has asked for answers within 28 days.', 1);
  for (const [k, t] of [['Booking chased', 'We have sent your client a reminder to book. Please ask them to use the secure link or call us on 0116 000 0000.'], ['Records requested', 'Please upload the full GP records, including entries for the 5 years before the incident.'], ['Report released', 'The report is now available to download from the portal.']])
    insert('INSERT INTO message_templates (title, body) VALUES (?,?)', [k, t]);

  run(`UPDATE threads SET id = id`); // no-op
  console.log('\n✔ Seed complete.\n');
  console.log('All accounts use the password:  ' + PW);
  console.log('Sign-in codes are shown on screen (DEV_SHOW_CODES=true) and in Admin > Notification outbox.\n');
  console.table([
    { role: 'Medicolex Super Admin', email: 'admin@medicolex.co.uk' },
    { role: 'Solicitor – firm admin (Harlow & Co)', email: 'sarah.patel@harlowlegal.co.uk' },
    { role: 'Solicitor – fee-earner (Harlow & Co)', email: 'james.wright@harlowlegal.co.uk' },
    { role: 'Solicitor – firm admin (Midlands Injury, deferred)', email: 'emma.clarke@midlandsinjury.co.uk' },
    { role: 'Solicitor – fee-earner (Midlands Injury)', email: 'tom.baker@midlandsinjury.co.uk' },
    { role: 'Solicitor – firm admin (Rugby Claims, monthly)', email: 'olivia.hughes@rugbyclaims.co.uk' },
    { role: 'Doctor – Shoulder & Elbow', email: 'anand.mehta@medicolex-experts.co.uk' },
    { role: 'Doctor – Shoulder & Elbow', email: 'claire.thompson@medicolex-experts.co.uk' },
    { role: 'Doctor – Hand & Wrist', email: 'rohan.iyer@medicolex-experts.co.uk' },
    { role: 'Doctor – Hand & Wrist', email: 'sophie.bennett@medicolex-experts.co.uk' },
    { role: 'Doctor – both specialties', email: 'david.okafor@medicolex-experts.co.uk' },
  ]);
  console.log('Patient magic links (open in a private window; enter the date of birth shown):');
  for (const t of tokens) {
    const st = getCase(get<{ id: number }>('SELECT id FROM cases WHERE reference = ?', [t.ref])!.id)!.status;
    console.log(`  ${t.ref}  [${st}]  ${t.name}  DOB ${t.dob}   →  http://localhost:3000/p/${t.token}`);
  }
  const { db: dbh, resetDbHandle } = await import('../src/lib/db');
  dbh().pragma('wal_checkpoint(TRUNCATE)');
  resetDbHandle();
  fs.writeFileSync(path.resolve(process.cwd(), 'data/patient-links.txt'), tokens.map((t) => `${t.ref}\t${t.name}\tDOB ${t.dob}\thttp://localhost:3000/p/${t.token}`).join('\n') + '\n');
}

function nextWeekday(d: (n: number) => string, minOffset: number, weekday: number): number {
  for (let off = minOffset; off < minOffset + 14; off++) if (new Date(d(off) + 'T12:00:00Z').getUTCDay() === weekday) return off;
  return minOffset;
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
