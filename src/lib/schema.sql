PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS firms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sra_number TEXT,
  address TEXT,
  postcode TEXT,
  phone TEXT,
  billing_name TEXT,
  billing_email TEXT,
  payment_terms TEXT NOT NULL DEFAULT 'on_delivery',   -- on_delivery | deferred
  payment_days INTEGER NOT NULL DEFAULT 30,
  invoice_mode TEXT NOT NULL DEFAULT 'per_report',     -- per_report | monthly
  long_stop_months INTEGER NOT NULL DEFAULT 24,
  status TEXT NOT NULL DEFAULT 'pending',              -- pending | approved | suspended
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL,                     -- super_admin | case_manager | qa_reviewer | finance | firm_admin | fee_earner | doctor
  firm_id INTEGER REFERENCES firms(id),
  status TEXT NOT NULL DEFAULT 'active',  -- active | invited | disabled
  twofa_method TEXT NOT NULL DEFAULT 'email', -- email | sms | totp
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  invite_token_hash TEXT,
  invite_expires_at TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  twofa_passed INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  stored_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  uploaded_by INTEGER REFERENCES users(id),
  scan_status TEXT NOT NULL DEFAULT 'clean',   -- clean | infected | pending
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS specialties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  slot_minutes INTEGER NOT NULL DEFAULT 45,
  buffer_minutes INTEGER NOT NULL DEFAULT 15,
  report_template TEXT NOT NULL,      -- JSON
  exam_schema TEXT NOT NULL,          -- JSON
  questionnaire_schema TEXT NOT NULL, -- JSON
  qa_checklist TEXT NOT NULL          -- JSON
);

CREATE TABLE IF NOT EXISTS report_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  specialty_id INTEGER NOT NULL REFERENCES specialties(id),
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS price_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  specialty_id INTEGER NOT NULL REFERENCES specialties(id),
  item TEXT NOT NULL,       -- report | urgent | dna | part35 | addendum | reexam | amendment
  report_type_id INTEGER REFERENCES report_types(id),
  label TEXT NOT NULL,
  amount_pence INTEGER NOT NULL,
  UNIQUE(specialty_id, item, report_type_id)
);

CREATE TABLE IF NOT EXISTS firm_prices (
  firm_id INTEGER NOT NULL REFERENCES firms(id),
  price_item_id INTEGER NOT NULL REFERENCES price_items(id),
  amount_pence INTEGER NOT NULL,
  PRIMARY KEY (firm_id, price_item_id)
);

CREATE TABLE IF NOT EXISTS venues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  postcode TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS doctors (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  title TEXT,
  gmc_number TEXT,
  qualifications TEXT,
  ml_training TEXT,
  indemnity_provider TEXT,
  indemnity_expiry TEXT,
  signature_file_id TEXT REFERENCES files(id),
  cv_file_id TEXT REFERENCES files(id),
  bank_name TEXT,
  bank_sort_code TEXT,
  bank_account TEXT,
  bio TEXT
);

CREATE TABLE IF NOT EXISTS doctor_specialties (
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  specialty_id INTEGER NOT NULL REFERENCES specialties(id),
  PRIMARY KEY (doctor_id, specialty_id)
);

CREATE TABLE IF NOT EXISTS doctor_venues (
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  PRIMARY KEY (doctor_id, venue_id)
);

CREATE TABLE IF NOT EXISTS doctor_fee_rates (
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  specialty_id INTEGER NOT NULL REFERENCES specialties(id),
  item TEXT NOT NULL,   -- report | part35 | addendum | reexam | amendment | dna
  amount_pence INTEGER NOT NULL,
  PRIMARY KEY (doctor_id, specialty_id, item)
);

CREATE TABLE IF NOT EXISTS doctor_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  doc_type TEXT NOT NULL,     -- indemnity | gmc | cv | training | other
  label TEXT,
  file_id TEXT REFERENCES files(id),
  expiry_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS claimants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  dob TEXT NOT NULL,
  address TEXT,
  postcode TEXT,
  phone TEXT,
  email TEXT,
  nhs_number TEXT,
  hand_dominance TEXT,
  occupation TEXT
);

CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL UNIQUE,
  specialty_id INTEGER NOT NULL REFERENCES specialties(id),
  firm_id INTEGER NOT NULL REFERENCES firms(id),
  fee_earner_id INTEGER NOT NULL REFERENCES users(id),
  claimant_id INTEGER NOT NULL REFERENCES claimants(id),
  solicitor_ref TEXT,
  incident_date TEXT,
  incident_type TEXT,
  claim_type TEXT,
  injured_side TEXT,
  injury_description TEXT,
  report_type_id INTEGER REFERENCES report_types(id),
  turnaround TEXT NOT NULL DEFAULT 'standard',
  special_requirements TEXT,
  interpreter_needed INTEGER NOT NULL DEFAULT 0,
  interpreter_language TEXT,
  accessibility_needs TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_allocation',
  prev_status TEXT,
  hold_reason TEXT,
  doctor_id INTEGER REFERENCES users(id),
  price_pence INTEGER NOT NULL DEFAULT 0,
  dna_count INTEGER NOT NULL DEFAULT 0,
  booking_reminders_sent INTEGER NOT NULL DEFAULT 0,
  last_booking_reminder_at TEXT,
  target_appointment_by TEXT,
  target_release_by TEXT,
  shared_with_firm INTEGER NOT NULL DEFAULT 1,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT,
  attended_at TEXT,
  released_at TEXT,
  settled_at TEXT,
  closed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS case_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  user_id INTEGER REFERENCES users(id),
  actor TEXT,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  visible_to_solicitor INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS case_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  file_id TEXT NOT NULL REFERENCES files(id),
  doc_type TEXT NOT NULL,   -- instruction | medical_records | gp_notes | imaging | witness | ncs | exam_photo | message_attachment | other
  label TEXT,
  page_count INTEGER,
  uploaded_by INTEGER REFERENCES users(id),
  solicitor_visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | accepted | declined | expired | withdrawn
  reason TEXT,
  conflict_json TEXT,
  responded_at TEXT
);

CREATE TABLE IF NOT EXISTS availability_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES availability_sessions(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'    -- open | blocked | booked
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  slot_id INTEGER REFERENCES slots(id),
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'booked',  -- booked | attended | dna | cancelled
  booked_by TEXT NOT NULL DEFAULT 'patient',
  reminder72_sent INTEGER NOT NULL DEFAULT 0,
  reminder24_sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS magic_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL DEFAULT 'patient',
  expires_at TEXT NOT NULL,
  dob_attempts INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  session_hash TEXT,
  session_expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  wording_version TEXT NOT NULL,
  wording_text TEXT NOT NULL,
  items_json TEXT NOT NULL,
  signed_name TEXT NOT NULL,
  signature_file_id TEXT REFERENCES files(id),
  pdf_file_id TEXT REFERENCES files(id),
  ip TEXT,
  user_agent TEXT,
  signed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS questionnaires (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL UNIQUE REFERENCES cases(id),
  answers_json TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS exam_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  appointment_id INTEGER REFERENCES appointments(id),
  data_json TEXT NOT NULL,
  remarks TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  author_id INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recordings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  appointment_id INTEGER REFERENCES appointments(id),
  file_id TEXT NOT NULL REFERENCES files(id),
  label TEXT,
  duration_sec INTEGER,
  source TEXT NOT NULL DEFAULT 'live',      -- live | offline | upload
  status TEXT NOT NULL DEFAULT 'uploaded',  -- uploaded | transcribing | transcribed | failed
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transcripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recording_id INTEGER NOT NULL REFERENCES recordings(id),
  version INTEGER NOT NULL,
  segments_json TEXT NOT NULL,
  speakers_json TEXT NOT NULL,
  is_machine INTEGER NOT NULL DEFAULT 0,
  provider TEXT,
  edited_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  kind TEXT NOT NULL DEFAULT 'main',      -- main | addendum | part35_answers | amendment | reexam
  request_id INTEGER,
  status TEXT NOT NULL DEFAULT 'drafting', -- drafting | in_qa | returned | awaiting_signature | signed | released
  current_version INTEGER NOT NULL DEFAULT 0,
  released_version INTEGER,
  released_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS report_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id),
  version INTEGER NOT NULL,
  sections_json TEXT NOT NULL,
  ai_flags_json TEXT NOT NULL DEFAULT '{}',
  sources_json TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(report_id, version)
);

CREATE TABLE IF NOT EXISTS qa_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id),
  version INTEGER NOT NULL,
  reviewer_id INTEGER REFERENCES users(id),
  checklist_json TEXT NOT NULL,
  comments TEXT,
  outcome TEXT NOT NULL,   -- approved | returned
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id),
  version INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  signature_file_id TEXT REFERENCES files(id),
  pdf_file_id TEXT REFERENCES files(id),
  pdf_sha256 TEXT,
  ip TEXT,
  signed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS post_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  report_id INTEGER REFERENCES reports(id),
  type TEXT NOT NULL,          -- part35 | amendment | addendum | reexam
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',  -- submitted | with_doctor | answered | released | rejected
  fee_pence INTEGER NOT NULL DEFAULT 0,
  admin_note TEXT,
  response_report_id INTEGER REFERENCES reports(id),
  raised_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  type TEXT NOT NULL,          -- solicitor | doctor
  UNIQUE(case_id, type)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES threads(id),
  sender_id INTEGER REFERENCES users(id),
  body TEXT NOT NULL,
  file_id TEXT REFERENCES files(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS thread_reads (
  thread_id INTEGER NOT NULL REFERENCES threads(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (thread_id, user_id)
);

CREATE TABLE IF NOT EXISTS message_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  firm_id INTEGER NOT NULL REFERENCES firms(id),
  item TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_pence INTEGER NOT NULL,
  invoice_id INTEGER REFERENCES invoices(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  firm_id INTEGER NOT NULL REFERENCES firms(id),
  case_id INTEGER REFERENCES cases(id),
  status TEXT NOT NULL DEFAULT 'issued',   -- issued | part_paid | paid | void
  terms TEXT NOT NULL,                     -- on_delivery | deferred
  issue_date TEXT NOT NULL,
  due_date TEXT,                           -- NULL while deferred and not settled
  long_stop_date TEXT,
  settled_at TEXT,
  subtotal_pence INTEGER NOT NULL,
  vat_pence INTEGER NOT NULL,
  total_pence INTEGER NOT NULL,
  credited_pence INTEGER NOT NULL DEFAULT 0,
  paid_pence INTEGER NOT NULL DEFAULT 0,
  chasers_paused INTEGER NOT NULL DEFAULT 0,
  chaser_stages TEXT NOT NULL DEFAULT '',
  stripe_session_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  case_id INTEGER REFERENCES cases(id),
  description TEXT NOT NULL,
  amount_pence INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  amount_pence INTEGER NOT NULL,
  method TEXT NOT NULL,         -- stripe | bank_transfer
  reference TEXT,
  recorded_by INTEGER REFERENCES users(id),
  paid_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS credit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  amount_pence INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS doctor_fee_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  case_id INTEGER REFERENCES cases(id),
  item TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_pence INTEGER NOT NULL,
  statement_id INTEGER REFERENCES doctor_statements(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS doctor_statements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  doctor_id INTEGER NOT NULL REFERENCES users(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_pence INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',   -- issued | paid
  paid_at TEXT,
  payment_reference TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  case_id INTEGER REFERENCES cases(id),
  channel TEXT NOT NULL,          -- email | sms | in_app
  to_address TEXT,
  template TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  link TEXT,
  status TEXT NOT NULL DEFAULT 'logged',  -- logged | sent | failed
  error TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE INDEX IF NOT EXISTS idx_cases_firm ON cases(firm_id);
CREATE INDEX IF NOT EXISTS idx_cases_doctor ON cases(doctor_id);
CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
CREATE INDEX IF NOT EXISTS idx_events_case ON case_events(case_id);
CREATE INDEX IF NOT EXISTS idx_docs_case ON case_documents(case_id);
CREATE INDEX IF NOT EXISTS idx_slots_doctor ON slots(doctor_id, start_at);
CREATE INDEX IF NOT EXISTS idx_appts_case ON appointments(case_id);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
