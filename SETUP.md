# Local Setup Guide (Fresh Clone on Windows)

Follow these steps to run the City Council Invoice Triage tool locally from a fresh clone on Windows.

> **Important:** Each developer or reviewer uses **their own Gemini API key** and **their own PostgreSQL database** (e.g. a free Neon project). Never commit `.env.local` or share live secrets.

---

## 1. Install Node.js LTS

Install **Node.js 22 LTS** (built and tested on **Node `22.15.1`**, recorded in [`.nvmrc`](./.nvmrc) and `package.json` `engines`).

Verify in PowerShell:
```powershell
node -v
npm -v
```

---

## 2. Clone and Install Dependencies

```powershell
git clone <YOUR-GITHUB-REPO-URL>
cd council-invoice-triage
npm install
```

`package-lock.json` is tracked in the repository so installs match tested dependency versions.

---

## 3. Create `.env.local`

Copy the template file in PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Open `.env.local` and fill in your own values:

- **`GEMINI_API_KEY`**: Your Google AI Studio Gemini API key.
- **`DATABASE_URL`**: Your Neon (or Supabase) PostgreSQL connection string (`postgresql://...?sslmode=require`).
- **`BANK_HASH_PEPPER`**: A random 32+ character secret string (e.g. generate with PowerShell `[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))`).
  > **Warning:** Once you have saved invoice records into Postgres, **keep `BANK_HASH_PEPPER` unchanged**. Changing the pepper changes the computed SHA-256 hash for every supplier's bank details, causing every returning supplier to trigger a false `RED` bank-detail change alert.
- **`APP_ACCESS_CODE`** *(optional)*: Leave blank/commented in local development to skip the login gate. Set it if deploying a shared preview URL.

Verify all required keys are set (prints `true`/`false` only, never secret values):

```powershell
npm run check:env
```

---

## 4. Initialise PostgreSQL Schema (Neon)

1. Create a free project at [neon.tech](https://neon.tech) and copy the pooled connection string into `DATABASE_URL` in `.env.local`.
2. Open the **SQL Editor** in Neon, paste the full contents of [`db/schema.sql`](./db/schema.sql), and click **Run**.
3. Confirm the `invoices` table and its indexes (`idx_invoices_file_hash`, `idx_invoices_vendor_invoice_norm`, `idx_invoices_decided_at_desc`) exist.

*(Note: If you launch without `DATABASE_URL`, the app still runs review triage, but displays a database-unavailable banner and adds an `AMBER` warning that duplicate checking was skipped.)*

---

## 5. Run Locally

Start the development server:

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser and test with the synthetic invoices in [`test-invoices/`](./test-invoices).

Useful commands:
- `npm test` — Run all Vitest unit tests (pure validation, integer-pence math, normalisation, duplicate rules, bank hashing/redaction/override, CSV injection protection, rate limiter, access gate).
- `npm run typecheck` — Run TypeScript type checking.
- `npm run lint` — Run ESLint.
- `npm run build` — Build the production bundle.
- `npm run eval` — Dry-run evaluation of all 9 files in `test-invoices/` against `test-invoices/true-values.json` (requires `GEMINI_API_KEY`; never writes to Postgres).
