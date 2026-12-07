# Deployment Guide (Vercel Free Tier + Neon PostgreSQL)

This guide covers deploying the City Council Invoice Triage tool on Vercel's Hobby (free) tier with a free Neon PostgreSQL database.

> **Important:** Keep synthetic test data only on free-tier Gemini keys. Do not upload real supplier invoices or personal data without an enterprise AI agreement, SSO, and DPIA sign-off.

---

## 1. Provision PostgreSQL on Neon

1. Sign in at [neon.tech](https://neon.tech) and create a new project (choose a UK/EU region such as `eu-west-2` if desired).
2. In the Neon dashboard, copy the **Pooled connection string** (`postgresql://...?sslmode=require`).
3. Open the **SQL Editor** in Neon, paste the full contents of [`db/schema.sql`](./db/schema.sql), and click **Run**.
4. Verify that the `invoices` table and its three indexes (`idx_invoices_file_hash`, `idx_invoices_vendor_invoice_norm`, `idx_invoices_decided_at_desc`) were created.

*(Alternative via `psql`: `psql "$DATABASE_URL" -f db/schema.sql` — or use Supabase's SQL Editor with the same `db/schema.sql`.)*

---

## 2. Environment Variables

Configure these in **Vercel → Project → Settings → Environment Variables** (never commit `.env*` files):

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes | — | Google Gemini API key used by `POST /api/extract` and `GET /api/health`. |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Primary Gemini model ID. |
| `GEMINI_FALLBACK_MODEL` | No | `gemini-2.5-flash-lite` | Fallback model used if the primary model fails with 404 or exhausts 429/503 retries. |
| `ENABLE_SECOND_OPINION` | No | `false` | When `"true"`, runs a second independent extraction on `vendor_name`, `invoice_number`, and `total` (doubles Gemini API usage). |
| `DATABASE_URL` | Yes | — | Neon (or Supabase) PostgreSQL connection string for duplicate checking, bank-change alerts, and `/history`. |
| `BANK_HASH_PEPPER` | Yes in prod | dev fallback (throws in prod if unset) | Secret pepper (32+ random characters) mixed into SHA-256 hashes of supplier bank details. **Never change this once records exist in Postgres**, or every returning supplier will trigger a false `RED` bank-change alert. |
| `APP_ACCESS_CODE` | Recommended for shared demos | unset (disabled) | Enables the `/access` login gate (`httpOnly`, `secure`, `sameSite=lax` cookie) across all pages and `/api/*` routes. |

### Public vs Access-Gated Deployment (`APP_ACCESS_CODE`)
- **Access-gated (recommended for shared demos):** Set `APP_ACCESS_CODE` in Vercel to a strong shared passphrase. Anyone visiting `/` or `/history` is redirected to `/access`, and unauthenticated `/api/*` calls return `401`.
- **Public deployment (not recommended unless intentionally open):** Leave `APP_ACCESS_CODE` unset in Vercel so anyone with the URL can upload invoices (still subject to the 20 req/IP/hour rate limit on `/api/extract`).

---

## 3. Deploy to Vercel

1. Push this repository to GitHub (see [`README.md`](./README.md) or run `git init && git remote add origin <repo-url> && git push -u origin main`).
2. In [vercel.com](https://vercel.com), click **Add New → Project** and import your GitHub repository.
3. Keep the framework preset as **Next.js** (Build Command: `npm run build`, Install Command: `npm install`).
4. Add the Environment Variables from Section 2.
5. Click **Deploy**.

### Function Timeout Configuration
- [`app/api/extract/route.ts`](./app/api/extract/route.ts) exports `export const maxDuration = 60;` and enforces an internal 45-second Gemini timeout (`GEMINI_TIMEOUT_MS = 45_000`) so slow extractions return HTTP `504` cleanly.
- In **Vercel → Project → Settings → Functions**, verify **Function Max Duration** allows up to `60` seconds (supported on Hobby with Fluid Compute; standard Hobby without Fluid Compute caps at `10` seconds).

---

## 4. Known Free-Tier Limits

- **4.5 MB Request Body Limit (Vercel Hobby):** Vercel rejects requests over 4.5 MB before application code runs. This app caps uploads at **4 MB** (`MAX_FILE_SIZE_BYTES`) to stay safely below the limit.
- **Function Execution Timeout:** Large/multi-page PDFs can exceed 10 seconds if Fluid Compute is disabled.
- **Serverless Cold Starts & Rate Limit:** `POST /api/extract` uses an in-memory 20 req/IP/hour limiter ([`lib/rate-limit.ts`](./lib/rate-limit.ts)) that resets on cold starts and is per-instance.
- **Free-Tier Gemini Quotas & Privacy:** Subject to RPM/RPD limits; use synthetic invoices only.

---

## 5. Post-Deploy Smoke Test Checklist

Run these checks immediately against your live Vercel URL (`https://<your-app>.vercel.app`):

1. **Access gate & Health check:**
   - Open the URL; confirm `/access` prompts for `APP_ACCESS_CODE` (if set) and redirects to `/` after sign-in.
   - Check the footer **System status**: confirm `GEMINI_API_KEY: OK`, `Gemini: OK`, and `Database: OK`.
2. **Clean PDF upload + preview under production CSP + Approve:**
   - Upload `test-invoices/01-clean-gbp-vat.pdf`, click **Extract & Validate Invoice**.
   - Confirm the PDF renders inside the left-hand preview `<iframe>` with **no CSP errors** in browser DevTools Console.
   - Confirm status is `GREEN` ("Safe to approve"), enter your name in **Decided by**, and click **Approve Invoice**.
3. **Exact-file duplicate (`RED`):**
   - Re-upload the exact same `test-invoices/01-clean-gbp-vat.pdf`.
   - Confirm status is `RED` ("Do not pay") with `"Exact file duplicate"` naming your earlier approval, and confirm **Approve Invoice** is disabled.
4. **PNG preview under production CSP (`03-duplicate-of-01.png`):**
   - Upload `test-invoices/03-duplicate-of-01.png`, click **Extract & Validate Invoice**.
   - Confirm the PNG `<img>` preview renders cleanly under the production CSP and flags `RED` Rule B (`"Same invoice number duplicate"`).
5. **History & CSV Export:**
   - Open `/history`, confirm the dashboard counts and audit row appear, click **View audit** to inspect original vs final values, and click **Export Approved CSV** to confirm a valid `.csv` downloads.
