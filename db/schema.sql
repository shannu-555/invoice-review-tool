-- City Council Invoice Triage — Append-only audit & invoice history schema
-- Compatible with PostgreSQL 14+ (Supabase, Neon, or local Postgres).
--
-- DATA MINIMISATION:
-- We intentionally DO NOT store the uploaded invoice file bytes (PDF/PNG/JPG)
-- in the database. Only the cryptographic SHA-256 hash (file_hash) and
-- file_name are stored so exact-file duplicates can be detected without
-- retaining raw supplier documents.

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_hash TEXT NOT NULL,
  file_name TEXT NOT NULL,
  vendor_name TEXT,
  vendor_name_normalised TEXT NOT NULL DEFAULT '',
  invoice_number TEXT,
  invoice_number_normalised TEXT NOT NULL DEFAULT '',
  invoice_date TEXT,
  -- Money stored strictly as integer pence (never floating-point)
  total_pence INTEGER,
  currency TEXT,
  status TEXT NOT NULL CHECK (status IN ('GREEN', 'AMBER', 'RED')),
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  decision_reason TEXT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by TEXT NOT NULL,
  -- Bank details minimisation: store ONLY peppered SHA-256 hash + last 4 account digits.
  -- Raw sort codes and full account numbers are never stored in the database.
  bank_details_hash TEXT,
  bank_account_last4 TEXT,
  bank_override_note TEXT,
  bank_override_approver TEXT,
  original_extraction JSONB NOT NULL,
  final_values JSONB NOT NULL,
  edited_fields JSONB NOT NULL,
  checks JSONB NOT NULL
);

-- Idempotent upgrade statements if upgrading an earlier schema
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS bank_details_hash TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS bank_account_last4 TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS bank_override_note TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS bank_override_approver TEXT;

-- NOTE: A UNIQUE index is intentionally NOT placed on file_hash or
-- (vendor_name_normalised, invoice_number_normalised). Duplicate submissions
-- must be detected, surfaced to the clerk, and recorded if rejected rather
-- than crashing with a database constraint violation.

CREATE INDEX IF NOT EXISTS idx_invoices_file_hash
  ON invoices (file_hash);

CREATE INDEX IF NOT EXISTS idx_invoices_vendor_invoice_norm
  ON invoices (vendor_name_normalised, invoice_number_normalised);

CREATE INDEX IF NOT EXISTS idx_invoices_decided_at_desc
  ON invoices (decided_at DESC);
