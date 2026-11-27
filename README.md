# Medicolex Operations Platform

Medico-legal case management for **Medicolex** (ARANATH MEDICOLEGAL LIMITED). One web application for:

- Medicolex staff
- solicitor firms
- independent medical experts
- claimants (through a secure magic link)

At launch it covers **Shoulder & Elbow** and **Hand & Wrist**.

- **Stack:** Next.js 15 (App Router, Server Actions), React 19, TypeScript and Tailwind CSS.
- **Database:** SQLite (`better-sqlite3`).
- **Files:** stored on the application server's disk, encrypted with AES-256-GCM. No AWS or other cloud service is required.

---

## 1. Run it locally (about 3 minutes)

**Requirements:** Node.js 20 or 22 LTS, and npm. Windows, macOS and Linux are all supported.

```bash
cd medicolex
npm install            # installs dependencies (better-sqlite3 downloads a prebuilt binary)
 # Keep the supplied data/ and storage/ directories; do not run reset.
npm run dev            # http://localhost:3000
```

For a production-style run, use `npm run build` and then `npm start`.

The zip already contains a seeded database (`data/medicolex.db`) and its encrypted files (`storage/`). Keep this database unchanged for the deployed test environment. `npm run reset` is destructive and should only be used when intentionally creating a fresh demo.

> **Is `npm install` failing on `better-sqlite3`?** Make sure you are on Node 20 or 22 LTS. On Windows, if no prebuilt binary is available for your Node version, install the "Desktop development with C++" workload from the Visual Studio Build Tools, then run `npm install` again.

---

## 2. Test logins

Every account uses the same password: **`Medicolex!2026`**

| Role | Email | What to try |
|---|---|---|
| Medicolex Super Admin | `admin@medicolex.co.uk` | Allocation queue, QA and release, calendar, invoices, dashboards, settings |
| Solicitor – firm admin (Harlow & Co, pays on delivery, negotiated price) | `sarah.patel@harlowlegal.co.uk` | New instruction, firm users, invoices |
| Solicitor – fee-earner (Harlow & Co) | `james.wright@harlowlegal.co.uk` | Cases, released reports, Part 35 questions |
| Solicitor – firm admin (Midlands Injury, **deferred to settlement**) | `emma.clarke@midlandsinjury.co.uk` | Deferred invoice, "Mark claim as settled", Part 35 case |
| Solicitor – fee-earner (Midlands Injury) | `tom.baker@midlandsinjury.co.uk` | |
| Solicitor – firm admin (Rugby Claims, **monthly invoicing**) | `olivia.hughes@rugbyclaims.co.uk` | Monthly billing |
| Doctor – Shoulder & Elbow | `anand.mehta@medicolex-experts.co.uk` | Draft report, mark attendance on today's appointment |
| Doctor – Shoulder & Elbow (indemnity expiring soon) | `claire.thompson@medicolex-experts.co.uk` | Expiry warning, Part 35 answers |
| Doctor – Hand & Wrist | `rohan.iyer@medicolex-experts.co.uk` | **Pending case offer**, attended case with transcripts, ready for an AI draft |
| Doctor – Hand & Wrist | `sophie.bennett@medicolex-experts.co.uk` | |
| Doctor – both specialties | `david.okafor@medicolex-experts.co.uk` | Report awaiting signature |

**Two-step verification is mandatory.** After the password, a 6-digit code is sent by email. With `DEV_SHOW_CODES=true` (the default in `.env`), **the code is shown on screen** in a yellow box. Every code is also logged at **Admin → Notification outbox**. You can switch to an authenticator app under *Account* (QR code).

### Patient magic links

`npm run reset` prints a link per case and saves them to `data/patient-links.txt`. Open one in a private window and enter the date of birth shown. For example:

| Case | Claimant | Date of birth | Link |
|---|---|---|---|
| Awaiting booking (Shoulder & Elbow) | Sophie Turner | 1988-01-19 | `http://localhost:3000/p/demo-mlx-se-2026-00104` |
| Awaiting booking (Hand & Wrist, urgent) | Gurpreet Singh | 1969-05-30 | `http://localhost:3000/p/demo-mlx-hw-2026-00105` |
| Booked (rebook or cancel) | Laura Evans | 1995-09-08 | `http://localhost:3000/p/demo-mlx-se-2026-00106` |

> **Note:** the reference numbers depend on the seed. Use the ones printed by `npm run reset`.
>
> New links (after a doctor accepts, a reminder or a DNA) **replace** older ones. Find the newest link in **Admin → Notification outbox**. Running the scheduled jobs sends booking reminders, which also issue new links.

### Suggested walk-through (about 15 minutes)

1. **Instruct.** As `james.wright@…`, go to *New instruction*. Pick Hand & Wrist, upload any PDF and submit. Try the whiplash RTA claim type to see the MedCo block.
2. **Allocate.** As `admin@…`, open the *Allocation queue* and offer the case to Rohan Iyer.
3. **Accept.** As `rohan.iyer@…`, open *Case offers*, tick the conflict declaration and accept. The claimant's link is now in the outbox.
4. **Book.** Open the patient link, enter the date of birth, confirm details, sign consent, complete the questionnaire and book a slot.
5. **Examine.** As the doctor, use case *MLX-HW-…-00109* (already attended). Look at *Recordings and transcripts*, then use *Report → Generate AI first draft*. Edit, resolve the `[Doctor to confirm]` placeholders and *Submit for QA*.
   - To try recording, open a booked case, then *Consultation → Start recording*. The browser asks for microphone access.
   - Recording works offline. Recordings are queued, encrypted, on the device and upload when the connection returns.
6. **QA.** As admin, open *QA and release*, tick the checklist and approve.
7. **Sign.** As the doctor, sign using your stored or drawn signature. This produces a locked PDF with a SHA-256 hash.
8. **Release.** As admin, release the report. The invoice is raised and the doctor's fee is recorded.
9. **Solicitor.** As the solicitor, download the report, raise Part 35 questions, and pay the invoice through the test checkout.

---

## 3. What is built (mapped to the scope of work)

| Scope area | Where in the app |
|---|---|
| Four user types and permissions; internal roles ready to switch on | `lib/auth.ts`, `lib/cases.ts` (`canViewCase`, `caseScope`), `lib/access.ts`, *Settings → Staff* |
| Firm registration, Medicolex approval, firm admin and fee-earners, invitations | `/register`, *Admin → Solicitor firms*, *Solicitor → Firm and users*, `/invite/[token]` |
| Doctor profiles: GMC, specialties, venues, fee rates, indemnity and document expiry (blocks allocation) | *Admin → Doctors*, *Doctor → Profile* |
| Mandatory 2FA (email, SMS or authenticator), lockout after 5 failures, 30-minute idle timeout | `/login`, `/account`, `lib/auth.ts` |
| Specialty-first intake, whiplash/MedCo block, uploads (500 MB, virus-screened), duplicate check, live price, references `MLX-SE-…` / `MLX-HW-…` | `/solicitor/cases/new`, `lib/new-case.ts` |
| Manual allocation filtered by specialty, valid documents and next free slot; offer expiry; conflict-of-interest declaration | *Allocation queue*, *Doctor → Case offers* |
| Venues, sessions cut into 45-minute slots with 15-minute buffers, 6-week standard and 2-week urgent windows, block/unblock, calendar by doctor, venue or specialty | *Doctor → Availability*, *Admin → Calendar* |
| Magic link with DOB check (locks after 5), details, versioned consent with signature PDF, common and specialty questionnaires, self-booking, rebook/cancel up to 48 hours before | `/p/[token]` |
| Admin phone booking, reminders (72h/24h), booking chasers, DNA workflow with fee, rebooking and hold after 2 DNAs | Case → *Patient and booking*, `lib/booking.ts`, `lib/jobs.ts` |
| Consultation workspace, specialty exam forms (Hand & Wrist grip/pinch, ROM per joint, Tinel/Phalen…), photos | *Doctor → Case → Consultation* |
| Browser recording (desktop or mobile), **offline encrypted queue**, upload of existing audio, consent-gated | `components/Recorder.tsx`, `/api/recordings` |
| Speaker-separated transcripts, playback from any line, rename speakers, versioned edits with the machine original kept | `components/TranscriptEditor.tsx`, `lib/transcribe.ts` |
| AI-drafted report from template, documents, questionnaire, exam and transcripts, with source references `[S1] [Q1] [E1] [T1]`, single-section regeneration, locked declaration and statement of truth | `lib/ai.ts`, `components/case/ReportPanel.tsx` |
| Doctor draft → QA checklist (common + specialty) → e-signature → release; version history with word-level comparison; signed versions locked; branded PDF | `lib/reports.ts`, `lib/pdf.ts` |
| Part 35 questions, factual-accuracy amendments, addenda and re-examinations, priced by Medicolex, answered by the doctor through the same QA, sign and release flow | *Solicitor → Case → Report*, *Admin → Post-report requests* |
| Two separate message threads per case (solicitor ↔ Medicolex, doctor ↔ Medicolex), attachments, unread counts, templates | `components/case/Messages.tsx` |
| Price lists per specialty and firm overrides; per-report or monthly invoicing; on-delivery or deferred-to-settlement terms with long-stop; Stripe or bank transfer; chasers; credit notes; part payments; doctor self-billing statements; CSV exports | `lib/finance.ts`, *Invoices*, *Doctor fees* |
| Dashboards: status, firm, doctor, venue, specialty, turnaround against target, utilisation, revenue, aged debt, deferred value, doctor fees | *Admin → Dashboards and exports* |
| Notifications matrix (email, SMS, in-app); no clinical detail in emails | `lib/notify.ts`, *Notification outbox* |
| Append-only audit log (enforced by database triggers), file view/download logging, subject access export, restrict processing, retention job | *Audit log*, case *Overview*, `lib/jobs.ts` |
| Everything configurable: specialties (template, exam form, questionnaire, QA), report types, prices, venues, timings, consent wording, message templates | *Admin → Settings* |

---

## 4. Integrations: what runs locally and what is plug-in

Everything works locally with no external accounts. Add keys in `.env` to switch on the real services.

| Service | Without keys (default) | With keys |
|---|---|---|
| Email | Logged to *Notification outbox* | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (any UK SMTP provider) |
| SMS | Logged to outbox | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` |
| Card payments | Built-in **test checkout** (`/pay/[id]`, no money moves) | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`; webhook URL `/api/stripe/webhook` (event `checkout.session.completed`) |
| Transcription | Demo transcriber: a realistic speaker-separated transcript built from the case | `TRANSCRIBE_PROVIDER=openai`, `OPENAI_API_KEY` (choose a UK GDPR-compliant supplier with diarisation for production) |
| AI drafting | Built-in rules-based drafter (cites sources, leaves `[Doctor to confirm]` placeholders) | `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` (use a zero-retention, UK GDPR agreement) |
| Virus scan | Built-in screen (blocks executables and the EICAR test file) | Replace `scanBuffer()` in `lib/storage.ts` with a ClamAV daemon call |

### Scheduled jobs

These cover offer expiry, reminders, booking chasers, turnaround alerts, document expiry alerts, invoice chasers, monthly invoicing and statements, and recording retention. You can run them in any of three ways:

- **Admin → Settings → Scheduled jobs → Run now**
- `npm run jobs` (add `-- --monthly` to include month-end invoicing and statements)
- In production, every 15 minutes:
  ```
  */15 * * * * curl -s "https://app.medicolex.co.uk/api/cron?key=YOUR_CRON_SECRET"
  ```

---

## 5. Files and data

- **Database:** a single SQLite file at `DATABASE_PATH` (default `./data/medicolex.db`). The schema is in `src/lib/schema.sql` and is applied automatically.
- **Files:** stored under `STORAGE_DIR` (default `./storage`), encrypted with AES-256-GCM using `FILE_ENCRYPTION_KEY`. The database keeps only metadata, the IV and the auth tag.
  - Files are only ever served through `/api/files/[id]`, after a permission check and an audit entry.
  - Solicitors can never reach recordings, transcripts, photos or drafts.
- **Backups:** back up `data/` and `storage/` together, and keep `FILE_ENCRYPTION_KEY` safe. Without the key, the files cannot be read.

### Before going live

1. Generate new secrets: `FILE_ENCRYPTION_KEY` (64 hex characters, e.g. `openssl rand -hex 32`) and `CRON_SECRET`. Set `DEV_SHOW_CODES=false`.
2. Host in the UK (any UK VPS or dedicated server) with HTTPS, and set `APP_URL=https://…`.
3. Run `npm run build` and `npm start` behind Nginx or Caddy. Set the upload limit, e.g. `client_max_body_size 500m;`.
4. Set up nightly encrypted backups of `data/` and `storage/` and test restoring them.
5. Complete the DPIA and ICO registration. Have the consent wording and privacy notices reviewed by a lawyer. Sign data processing agreements with the email, SMS, transcription and AI suppliers.
6. Run a penetration test against the go-live gate in the scope of work.

---

## 6. Project structure

```
src/
  app/
    admin/        Medicolex console (dashboard, cases, allocation, QA, requests, calendar, firms, doctors, invoices, fees, dashboards, outbox, audit, settings)
    solicitor/    Solicitor portal (dashboard, new instruction, cases, messages, invoices, firm and users)
    doctor/       Expert portal (dashboard, offers, cases, availability, messages, statements, profile)
    p/[token]/    Patient magic-link journey
    api/          Files, recordings, PDFs, exports, subject access, cron, Stripe webhook
  components/     UI, case panels, recorder, transcript editor, signature pad, report editor
  lib/            db, auth, storage, booking, finance, reports, ai, transcribe, notify, jobs, pdf, specialty config
scripts/seed.ts   Dummy data covering every stage of the case lifecycle
```

### Useful commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build && npm start` | Production build and server |
| `npm run reset` | Wipe and re-seed the database and storage with dummy data |
| `npm run jobs` | Run the scheduled jobs once |


## CRM test deployment

- URL: http://92.205.160.39:8081/crm
- Runtime: Node 22; production build uses `NEXT_PUBLIC_BASE_PATH=/crm`.
- Dedicated service: `medicolex-crm`; application port: `127.0.0.1:3036`.
- Release directory: `/srv/medicolex-crm/current`.
- Persistent data, encrypted files, and environment: `/srv/medicolex-crm/shared`.
- Original database and encrypted files are backed up together in `/srv/medicolex-crm/backups`.
- No automated scheduled jobs are enabled, to preserve the supplied test scenarios.
- Source control excludes the database, storage, patient links, and deployment secrets.
- Keep `FILE_ENCRYPTION_KEY` unchanged while using the existing encrypted files.
- Test two-step codes are displayed on screen (`DEV_SHOW_CODES=true`).
- Browser microphone recording requires HTTPS; the requested HTTP test address supports file uploads but not microphone capture in ordinary browsers.

To update code, prepare a new release, link the shared `.env`, run `npm ci` and `npm run build` with Node 22, then update `current` and restart `medicolex-crm`. Do not run the `setup`, `seed`, `reset`, or `jobs` commands during deployment.


Deployment verification: production builds passed locally and on the server. HTTP checks passed for admin, solicitor, and doctor password/2FA login, dashboards, case lists, and logout, plus an encrypted document download and cases CSV export. The original business-data tables were compared against the backup and remained unchanged (12 users, 22 cases, 136 files). Login testing adds normal session, notification, and audit records. Browser visual testing was unavailable in the deployment session.

The locked dependency audit reports 3 findings (2 high, 1 moderate), involving Nodemailer and PostCSS/Next. Major-version upgrades were not applied as part of this test deployment; SMTP is unconfigured. Review these dependencies before production use.


## Domain setup (DNS pending)

Requested addresses are `https://medicolex.co.uk` for the public website and `https://app.medicolex.co.uk` for the CRM.

Server preparation completed on 27 November 2026:
- Nginx virtual hosts for `medicolex.co.uk`, `www.medicolex.co.uk`, and `app.medicolex.co.uk` are installed on port 80.
- The root-path CRM build runs as `medicolex-crm-app` on `127.0.0.1:3037`, from `/srv/medicolex-crm/domain-current` with `/srv/medicolex-crm/shared/domain.env`.
- It uses the existing shared database, encrypted files, and encryption key. The original `/crm` service remains available until domain cutover is verified.
- Direct Host-header checks returned HTTP 200 for the website and the CRM login; the root-path CRM production build passed.
- The website repository Actions variable `SITE_URL` and server `NEXT_PUBLIC_SITE_URL` are set to `https://medicolex.co.uk`. Its static canonical URLs still require a new build after DNS/TLS setup.

Required GoDaddy DNS changes: replace both existing apex A values with `92.205.160.39`, add `app A 92.205.160.39`, and retain `www CNAME medicolex.co.uk`.

After DNS resolves correctly: obtain valid certificates using the webroot `/srv/medicolex-domains/acme`, enable HTTPS and HTTP-to-HTTPS redirects, rebuild/deploy the public website with its canonical URL (use a new release; the existing deployment script reuses directories keyed by commit), verify HTTPS login and file downloads, and then redirect the old CRM address to the new subdomain. Do not reset or reseed data.
