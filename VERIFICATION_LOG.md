# Verification Log

> **Live Gemini Evaluation Status:** `NOT RUN` (no `GEMINI_API_KEY` or `DATABASE_URL` configured in this environment).
> Run `npm run eval` after setting `GEMINI_API_KEY` in `.env.local` to execute live dry-run extraction across all 9 files and overwrite this log with observed results.
>
> **Caveat:** This test set consists of **9 synthetic invoices made by one script** (`test-invoices/`); it is not a representative sample of real council supplier documents.

| # | file | scenario | expected status | actual status | wrong fields (true vs extracted) | how checked | notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `01-clean-gbp-vat.pdf` | Clean GBP invoice with 20% VAT | GREEN | NOT RUN | NOT RUN | Automated file/validation checks pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 2 | `02-totals-mismatch.pdf` | Totals that do not add up (£774 expected vs £724 printed) | RED | NOT RUN | NOT RUN | Automated file/validation checks pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 3 | `03-duplicate-of-01.png` | Same vendor & invoice number as #1 in a PNG file | RED (after #1 saved) | NOT RUN | NOT RUN | Automated normalisation & Rule B pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 4 | `04-missing-invoice-number.pdf` | Missing invoice number | AMBER | NOT RUN | NOT RUN | Automated file/validation checks pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 5 | `05-ambiguous-date.png` | Ambiguous numeric date `03/04/2025` | AMBER | NOT RUN | NOT RUN | Automated file/validation checks pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 6 | `06-usd-invoice.pdf` | USD currency invoice | AMBER | NOT RUN | NOT RUN | Automated file/validation checks pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 7 | `07-credit-note.pdf` | Credit note with negative total (-£180.00) | AMBER (negative amount) or RED (non-invoice) | NOT RUN | NOT RUN | Magic-byte/size checks pass; live Gemini classification NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 8 | `08-not-an-invoice-letter.pdf` | Informational letter (not an invoice) | RED | NOT RUN | NOT RUN | Automated file/validation checks pass (`lib/test-invoices-pipeline.test.ts`); live Gemini eval NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |
| 9 | `09-messy-rotated-stamped.png` | Rotated, low-contrast scan with stamp over total | AMBER / RED | NOT RUN | NOT RUN | Magic-byte/size checks pass; live Gemini OCR/confidence NOT RUN | Needs `GEMINI_API_KEY` via `npm run eval` |

## What the tool got wrong

`NOT RUN` — live extraction has not been executed yet because `GEMINI_API_KEY` is not configured in `.env.local`. Once you add your key and run `npm run eval`, this section will be populated with every field mismatch, unexpected status, and extraction failure without tidying them.

## Manual checks still to do by hand

Even after `npm run eval` passes, test these scenarios manually in the running app + Postgres (`npm run dev`):

1. **Phone photo**: Photograph a printed synthetic invoice on a mobile phone (skew, shadows, glare, >1 MB JPEG) and upload it to check image orientation, preview rendering, and Gemini legibility/confidence tagging.
2. **Two-tab race condition**: Open `/` in two browser tabs with the same clean invoice extracted in both. Approve in Tab 1 (writes to Postgres), then click **Approve Invoice** in Tab 2 — confirm the server returns HTTP `409 Conflict` and blocks the second approval with a `RED` duplicate message.
3. **Forged `POST` of a `RED` invoice as `"approved"`**: Send a raw `POST /api/invoices` JSON request (via `curl` or DevTools) with `"decision": "approved"` for a non-invoice (`is_invoice: false`), an exact-file duplicate, or a totals-mismatch invoice — confirm the server rejects it (`409 Conflict`) and never writes an `approved` row.
4. **Same invoice number from two different vendors**: Approve `INV-0042` from Vendor A, then upload `INV-0042` from Vendor B — confirm it does **not** trigger a Rule B duplicate (`[YOUR VERIFICATION]`; also covered by unit tests in `lib/duplicates.test.ts`).
5. **Similar invoice numbers (`INV-100` vs `INV-1000`)**: Approve `INV-100` for a vendor, then upload `INV-1000` for the same vendor — confirm they do **not** match as duplicates (`[YOUR VERIFICATION]`; also covered by unit tests in `lib/normalise.test.ts` and `lib/duplicates.test.ts`).
