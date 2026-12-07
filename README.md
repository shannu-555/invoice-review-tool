<<<<<<< HEAD
# Invoice Review Tool: [YOUR ANSWER NEEDED]

> **Time spent:** [YOUR ANSWER NEEDED]  
> **Submission deadline:** [YOUR ANSWER NEEDED]  
> **GitHub repository:** [YOUR ANSWER NEEDED]

## The problem, in my words

[YOUR ANSWER NEEDED]

## Questions I asked (and the answers), and questions I'd still ask

See [`QUESTIONS_AND_ASSUMPTIONS.md`](./QUESTIONS_AND_ASSUMPTIONS.md) for the 10 council discovery questions grouped by theme and the assumption implemented for each (including bank-detail changes, override authority, and payment-system CSV import format).

- **Answers received from the council team:** [YOUR ANSWER NEEDED]
- **Open questions I would still ask before production:** [YOUR ANSWER NEEDED]

## Assumptions I made

Key assumptions implemented in the codebase (details in [`QUESTIONS_AND_ASSUMPTIONS.md`](./QUESTIONS_AND_ASSUMPTIONS.md)):

- **UK-first defaults**: Ambiguous numeric dates (`03/04/2025` where both parts `<= 12` and unequal) assume UK `DD/MM/YYYY` and warn `AMBER`. VAT sanity checks target `~0%`, `~5%`, and `~20%`; non-GBP invoices warn `AMBER`.
- **Missing required fields are AMBER, not RED**: Missing `vendor_name`, `invoice_number`, `invoice_date`, `total`, or `currency` warn `AMBER` so a clerk can fill them in from the side-by-side preview and record the edit, whereas `RED` is reserved for non-invoice documents, duplicates, supplier bank-detail changes, future-dated/reversed dates, and arithmetic mismatches.
- **Simple demo identity**: Clerks type their name (`decided_by`) and, when overriding a bank change, a `Second approver` name. Production requires council SSO/RBAC.
- **Synthetic demo data only**: Use synthetic invoices only; no raw invoice bytes or raw bank numbers are persisted in Postgres.

## What I built and how to run it

### Setup (Fresh Clone on Windows)

See [`SETUP.md`](./SETUP.md) for step-by-step Windows setup (Node `22.15.1` via [`.nvmrc`](./.nvmrc), `npm install`, `.env.local`, `npm run check:env`, Neon `db/schema.sql`, `npm run dev`) and [`DEPLOY.md`](./DEPLOY.md) for Vercel + Neon deployment and the post-deploy smoke test checklist.

Quick start:
```powershell
npm install
Copy-Item .env.example .env.local
# Add GEMINI_API_KEY, DATABASE_URL, and BANK_HASH_PEPPER to .env.local
npm run check:env
npm run dev
```

### Architecture

- **Frontend (Next.js App Router, TypeScript, Tailwind CSS)**:
  - `/` ([`app/page.tsx`](./app/page.tsx), [`components/InvoiceReviewWorkspace.tsx`](./components/InvoiceReviewWorkspace.tsx)): Multi-file **Review Queue** (processes up to 3 invoices concurrently, showing file name, vendor, total, and `GREEN`/`AMBER`/`RED`/`Processing`/`Failed` status). Clicking any row opens the responsive split review view: sticky PDF/PNG/JPG preview on the left; status banner ([`components/StatusBanner.tsx`](./components/StatusBanner.tsx)), editable invoice form + line items + bank details with on-focus `"Model-reported source text (unverified)"` tooltips ([`components/InvoiceForm.tsx`](./components/InvoiceForm.tsx)), and Approve / Override / Reject sign-off ([`components/DecisionPanel.tsx`](./components/DecisionPanel.tsx)) on the right.
  - `/history` ([`app/history/page.tsx`](./app/history/page.tsx), [`components/HistoryView.tsx`](./components/HistoryView.tsx)): Summary dashboard (counts by status/decision, duplicates caught, fields edited), filterable history table, **Export Approved CSV** ([`app/api/invoices/export/route.ts`](./app/api/invoices/export/route.ts), [`lib/csv.ts`](./lib/csv.ts)), and append-only Audit Detail showing original vs final values.
  - `/access` ([`app/access/page.tsx`](./app/access/page.tsx), [`middleware.ts`](./middleware.ts)) & `/api/health` ([`app/api/health/route.ts`](./app/api/health/route.ts), [`components/HealthFooter.tsx`](./components/HealthFooter.tsx)): Optional shared `APP_ACCESS_CODE` gate (`httpOnly`, `secure` in prod, `sameSite=lax` cookie; skipped when unset) and footer system-health indicator.
- **Extraction (`POST /api/extract`)**:
  - Validates MIME type (`application/pdf`, `image/png`, `image/jpeg`), magic bytes, and 4 MB size limit ([`lib/constants.ts`](./lib/constants.ts)).
  - Enforces 20 req/IP/hour in-memory rate limiting ([`lib/rate-limit.ts`](./lib/rate-limit.ts)), 45-second timeout (`maxDuration = 60`), up to 2 exponential-backoff retries on 429/503, configurable primary + fallback model (`GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL`), and strict JSON shape validation ([`lib/gemini.ts`](./lib/gemini.ts)).
  - Optional **Second-Opinion Check** (`ENABLE_SECOND_OPINION=true`, [`lib/second-opinion.ts`](./lib/second-opinion.ts)): runs a second independent extraction and flags `AMBER` if the two runs disagree on `vendor_name`, `invoice_number`, or `total`. **Doubles Gemini API usage per invoice when enabled.**
- **Pure Validation & Integer-Pence Money ([`lib/validate.ts`](./lib/validate.ts), [`lib/money.ts`](./lib/money.ts), [`lib/diff.ts`](./lib/diff.ts))**:
  - **Integer-pence arithmetic**: All money is parsed to integer pence (`toPence`) and multiplied via `BigInt` (`multiplyQuantityByPence`) with zero floating-point math for money.
  - **Status rules**:
    - `GREEN` ("Safe to approve"): All checks pass.
    - `AMBER` ("Needs a look"): Missing required fields (`vendor_name`, `invoice_number`, `invoice_date`, `total`, `currency`), non-GBP currency, negative amounts ("This looks like a credit note"), ambiguous `DD/MM` vs `MM/DD` dates, >12-month-old invoices, `due_date === invoice_date`, unusual VAT rate (not ~0%/5%/20%), low-confidence fields, `source_text` mismatch on `total`/`invoice_number`, second-opinion disagreements, Rule C possible duplicate, or skipped DB duplicate check. Requires ticking `"I have checked these warnings"` to approve.
    - `RED` ("Do not pay"): `is_invoice === false`, Rule A/B duplicates, `bank_details_changed`, future-dated `invoice_date`, invalid/reversed dates, or >1p arithmetic mismatches. Approve is disabled (only `bank_details_changed` alone can use `"Override with verification"`).
- **Duplicate Detection & Bank-Detail Control ([`lib/normalise.ts`](./lib/normalise.ts), [`lib/duplicates.ts`](./lib/duplicates.ts), [`lib/bank.ts`](./lib/bank.ts), [`lib/db.ts`](./lib/db.ts), [`db/schema.sql`](./db/schema.sql))**:
  - **Duplicate rules**: Rule A (`RED`, exact `file_hash`), Rule B (`RED`, same `normaliseVendor` + `normaliseInvoiceNumber`), Rule C (`AMBER`, same `normaliseVendor` + `total_pence` + `invoice_date` with a different invoice number). Rejected earlier invoices are included and labelled `"previously rejected"`.
  - **Bank-detail control**: Extracts `bank_sort_code` and `bank_account_number`, hashes them server-side with `BANK_HASH_PEPPER` (throws `BankHashPepperMissingError` in production if unset), stores **only** `bank_details_hash` + `bank_account_last4`, and redacts raw bank details from JSONB snapshots. If a known supplier changes bank details, raises `RED` (`"Bank details differ from previous invoices from this supplier. Verify by phone using a known number."`); overriding requires a ≥20-char phone verification note and a distinct `Second approver` (never permitted for non-invoices or duplicates).
  - **Data minimisation**: Uploaded file bytes are never stored in Postgres (only SHA-256 `file_hash` and `file_name`); no PII or bank numbers are logged to console.
- **Evaluation Harness ([`scripts/eval.ts`](./scripts/eval.ts))**:
  - `npm run eval` runs all files in `test-invoices/` in strict dry-run mode (in-memory duplicate list, zero DB writes) against `test-invoices/true-values.json` and writes `VERIFICATION_LOG.md`.

### Known Limits

- **Free-tier AI data privacy**: Free-tier Gemini keys must only be used with synthetic data, never real supplier invoices or personal data. Production requires zero-retention enterprise terms and DPIA approval.
- **4 MB Vercel body limit**: Uploads are capped at 4 MB (`MAX_FILE_SIZE_BYTES`) to stay beneath Vercel Hobby's 4.5 MB serverless request payload cap.
- **No real authentication**: Uses a typed `decided_by` field and an optional shared `APP_ACCESS_CODE` gate; production requires council SSO (e.g. Entra ID / OIDC) and RBAC.
- **Typed names are not a real second approver**: The `"Second approver"` field on a bank-change override is plain text rather than a cryptographically verified second user session.
- **Append-only at API level only**: Next.js exposes no `PUT`/`PATCH`/`DELETE` endpoints, but database-level immutability (`REVOKE UPDATE, DELETE` / Postgres triggers) must be configured in Postgres for strict audit compliance.
- **In-memory rate limit**: `POST /api/extract` rate limiting (20 req/IP/hour) resets on serverless cold starts and is not shared across concurrent instances.
- **`source_text` is model-reported and unverified**: Quoted snippets come from the extraction model itself (flagged `AMBER` if inconsistent with extracted `total` or `invoice_number`, but still require visual confirmation against the document preview).
- **Synthetic-only test set**: `test-invoices/` contains 9 synthetic files generated by one script, not real council supplier invoices.
- **Second-opinion API usage**: Setting `ENABLE_SECOND_OPINION=true` doubles Gemini API calls and quota consumption per invoice.
- **Document edge cases**: Handwriting, long multi-page PDFs (45s/Vercel timeout risk), non-GBP FX handling, and mixed-rate VAT invoices (`0%` + `20%` lines) trigger manual review warnings.

## How I checked it works

- **Automated unit & pipeline tests (`npm test`)**: **88/88 passed across 11 test files** covering integer-pence math, all validation rules, bank hashing/redaction/override controls, CSV formula sanitisation, `diffInvoice`, normalisation, duplicate rules A/B/C, rate limiting, access gate, Gemini shape/retries, and all 9 `test-invoices/` files.
- **Typecheck, lint, and production build**: `npm run typecheck`, `npm run lint`, and `npm run build` pass.
- **Live Gemini extraction & Postgres (`npm run eval`, `/history`)**: **NOT RUN** in this workspace because `GEMINI_API_KEY` and `DATABASE_URL` are not set (see [`VERIFICATION_LOG.md`](./VERIFICATION_LOG.md)).

## How I used AI tools

- **What Antigravity generated**: Next.js App Router scaffold, TypeScript types, Gemini `responseSchema` integration, pure validation/normalisation/duplicate/bank/CSV/diff/rate-limit/auth modules, Vitest test suites, Postgres schema and API routes, split-view queue UI, `/history` dashboard, `scripts/eval.ts`, and documentation skeletons.
- **Design choices made**: Missing required fields classified as `AMBER` rather than `RED`; integer-pence + `BigInt` arithmetic to eliminate float drift; strict data minimisation (hash-only file & bank storage, zero PII in logs); bank-change override restricted strictly to `bank_details_changed` with phone note + second approver.
- **Bugs found & fixed during review**:
  1. Production CSP lacked `'unsafe-eval'` / `ws:` in development mode, blocking Next.js client hydration until split into `DEVELOPMENT_CSP` vs `PRODUCTION_CSP`.
  2. `lib/bank.ts` silently fell back to a dev pepper when `BANK_HASH_PEPPER` was unset — fixed to throw `BankHashPepperMissingError` in production.
  3. `lib/bank.ts` scrubber used `length >= 4` across all `source_text` fields, risking corruption of overlapping invoice numbers — tightened to `length >= 6` and excluded `invoice_number` / totals.
  4. `lib/csv.ts` allowed `"-100"` in text cells without formula-quote prefixing — separated `escapeCsvText` from `escapeCsvNumeric`.
  5. `lib/validate.ts` `source_text` checks raised false `AMBER`s on `(£180.00)` accounting negatives and leading-zero invoice numbers — fixed and covered with regression tests.
- **My personal AI reflection & time spent:** [YOUR ANSWER NEEDED]

## What I'd do next with more time

- Integrate council SSO (Entra ID / OIDC) so `decided_by` and `Second approver` are authenticated identities rather than typed names.
- Enforce Postgres-level append-only permissions (`REVOKE UPDATE, DELETE` + audit triggers).
- Match `po_number` and supplier bank hashes against the council's live ERP / vendor master.
- Move rate limiting to Redis/Upstash and support direct-to-object-storage uploads for PDFs larger than Vercel's 4.5 MB limit.
- [YOUR ANSWER NEEDED]

## Demo: [YOUR ANSWER NEEDED]

- **Live URL / Screen recording:** [YOUR ANSWER NEEDED] (see [`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) for the 4-minute recording shot list)
- **GitHub Repository:** [YOUR ANSWER NEEDED]
=======
# invoice-review-tool
>>>>>>> ce589fee0bd1fc571cc4342f233583ecaf63124e
