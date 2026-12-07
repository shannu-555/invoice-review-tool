import { Pool, type QueryResultRow } from "pg";
import { redactBankDetailsForStorage } from "@/lib/bank";
import type { ApprovedExportRow } from "@/lib/csv";
import type { FieldChange } from "@/lib/diff";
import type {
  ExistingInvoiceRecord,
  ExtractedInvoice,
  InvoiceDecision,
  TriageStatus,
  ValidationCheck,
} from "@/lib/types";

export interface HistoryDashboardStats {
  totalCount: number;
  byStatus: {
    GREEN: number;
    AMBER: number;
    RED: number;
  };
  byDecision: {
    approved: number;
    rejected: number;
  };
  duplicatesCaught: number;
  fieldsEdited: number;
}

export interface StoredInvoiceSummary {
  id: string;
  created_at: string;
  decided_at: string;
  file_hash: string;
  file_name: string;
  vendor_name: string | null;
  vendor_name_normalised: string;
  invoice_number: string | null;
  invoice_number_normalised: string;
  invoice_date: string | null;
  total_pence: number | null;
  currency: string | null;
  status: TriageStatus;
  decision: InvoiceDecision;
  decision_reason: string | null;
  decided_by: string;
  bank_details_hash: string | null;
  bank_account_last4: string | null;
  bank_override_note: string | null;
  bank_override_approver: string | null;
}

export interface StoredInvoiceDetail extends StoredInvoiceSummary {
  original_extraction: ExtractedInvoice;
  final_values: ExtractedInvoice;
  edited_fields: FieldChange[];
  checks: ValidationCheck[];
}

export class DatabaseUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

const globalForPg = globalThis as unknown as {
  __councilPgPool?: Pool;
  __councilPgPoolUrl?: string;
};

function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new DatabaseUnavailableError(
      "DATABASE_URL is not configured. Duplicate checking and invoice history require Postgres.",
    );
  }

  if (globalForPg.__councilPgPool && globalForPg.__councilPgPoolUrl === connectionString) {
    return globalForPg.__councilPgPool;
  }

  const isLocal =
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1") ||
    connectionString.includes("sslmode=disable");

  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });

  globalForPg.__councilPgPool = pool;
  globalForPg.__councilPgPoolUrl = connectionString;
  return pool;
}

function wrapDbError(err: unknown): never {
  if (err instanceof DatabaseUnavailableError) {
    throw err;
  }
  const pgCode =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code)
      : undefined;

  if (pgCode === "42P01") {
    throw new DatabaseUnavailableError(
      "Database table 'invoices' does not exist yet. Run db/schema.sql on your Postgres database.",
    );
  }

  console.error("[db] query_error", { pgCode: pgCode ?? "UNKNOWN" });
  throw new DatabaseUnavailableError(
    "Database is currently unavailable. Check DATABASE_URL and network connectivity.",
  );
}

async function runQuery<T extends QueryResultRow>(
  sql: string,
  params: unknown[],
): Promise<T[]> {
  try {
    const pool = getPool();
    const res = await pool.query<T>(sql, params);
    return res.rows;
  } catch (err) {
    wrapDbError(err);
  }
}

function toIsoString(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

function mapCandidateRow(row: QueryResultRow): ExistingInvoiceRecord {
  return {
    id: String(row.id),
    created_at: toIsoString(row.created_at),
    decided_at: toIsoString(row.decided_at),
    file_hash: String(row.file_hash),
    file_name: String(row.file_name),
    vendor_name: row.vendor_name === null ? null : String(row.vendor_name),
    vendor_name_normalised: String(row.vendor_name_normalised ?? ""),
    invoice_number: row.invoice_number === null ? null : String(row.invoice_number),
    invoice_number_normalised: String(row.invoice_number_normalised ?? ""),
    invoice_date: row.invoice_date === null ? null : String(row.invoice_date),
    total_pence: row.total_pence === null ? null : Number(row.total_pence),
    currency: row.currency === null ? null : String(row.currency),
    status: row.status as TriageStatus,
    decision: row.decision as InvoiceDecision,
    decided_by: String(row.decided_by),
    bank_details_hash:
      row.bank_details_hash === null || row.bank_details_hash === undefined
        ? null
        : String(row.bank_details_hash),
    bank_account_last4:
      row.bank_account_last4 === null || row.bank_account_last4 === undefined
        ? null
        : String(row.bank_account_last4),
  };
}

function mapSummaryRow(row: QueryResultRow): StoredInvoiceSummary {
  return {
    ...mapCandidateRow(row),
    bank_details_hash:
      row.bank_details_hash === null || row.bank_details_hash === undefined
        ? null
        : String(row.bank_details_hash),
    bank_account_last4:
      row.bank_account_last4 === null || row.bank_account_last4 === undefined
        ? null
        : String(row.bank_account_last4),
    bank_override_note:
      row.bank_override_note === null || row.bank_override_note === undefined
        ? null
        : String(row.bank_override_note),
    bank_override_approver:
      row.bank_override_approver === null ||
      row.bank_override_approver === undefined
        ? null
        : String(row.bank_override_approver),
    decision_reason:
      row.decision_reason === null || row.decision_reason === undefined
        ? null
        : String(row.decision_reason),
  };
}

/**
 * Queries ONLY by indexed file_hash and normalised vendor name so duplicate
 * checking never loads the full invoices table.
 */
export async function findDuplicateCandidates(params: {
  fileHash: string;
  vendorNameNormalised: string;
}): Promise<ExistingInvoiceRecord[]> {
  const fileHash = params.fileHash.trim();
  const vendorNorm = params.vendorNameNormalised.trim();
  if (!fileHash && !vendorNorm) {
    return [];
  }

  const rows = await runQuery(
    `SELECT id, created_at, decided_at, file_hash, file_name,
            vendor_name, vendor_name_normalised,
            invoice_number, invoice_number_normalised,
            invoice_date, total_pence, currency,
            status, decision, decided_by,
            bank_details_hash, bank_account_last4
       FROM invoices
      WHERE ($1 <> '' AND file_hash = $1)
         OR ($2 <> '' AND vendor_name_normalised = $2)
      ORDER BY decided_at DESC
      LIMIT 100`,
    [fileHash, vendorNorm],
  );

  return rows.map(mapCandidateRow);
}

export interface InsertInvoiceParams {
  file_hash: string;
  file_name: string;
  vendor_name: string | null;
  vendor_name_normalised: string;
  invoice_number: string | null;
  invoice_number_normalised: string;
  invoice_date: string | null;
  total_pence: number | null;
  currency: string | null;
  status: TriageStatus;
  decision: InvoiceDecision;
  decision_reason: string | null;
  decided_by: string;
  bank_details_hash: string | null;
  bank_account_last4: string | null;
  bank_override_note?: string | null;
  bank_override_approver?: string | null;
  original_extraction: ExtractedInvoice;
  final_values: ExtractedInvoice;
  edited_fields: FieldChange[];
  checks: ValidationCheck[];
}

/**
 * Pure builder for database persistence. Redacts raw bank sort codes and full
 * account numbers from all JSONB snapshots and text fields before INSERT.
 */
export function buildInvoiceInsertPayload(params: InsertInvoiceParams) {
  const extraSecrets = [
    params.original_extraction.bank_sort_code,
    params.original_extraction.bank_account_number,
    params.final_values.bank_sort_code,
    params.final_values.bank_account_number,
  ];

  const safeOriginal = redactBankDetailsForStorage(
    params.original_extraction,
    extraSecrets,
  );
  const safeFinal = redactBankDetailsForStorage(
    params.final_values,
    extraSecrets,
  );

  return {
    file_hash: params.file_hash,
    file_name: params.file_name,
    vendor_name: params.vendor_name,
    vendor_name_normalised: params.vendor_name_normalised,
    invoice_number: params.invoice_number,
    invoice_number_normalised: params.invoice_number_normalised,
    invoice_date: params.invoice_date,
    total_pence: params.total_pence,
    currency: params.currency,
    status: params.status,
    decision: params.decision,
    decision_reason: params.decision_reason,
    decided_by: params.decided_by,
    bank_details_hash: params.bank_details_hash,
    bank_account_last4: params.bank_account_last4,
    bank_override_note: params.bank_override_note ?? null,
    bank_override_approver: params.bank_override_approver ?? null,
    original_extraction: safeOriginal,
    final_values: safeFinal,
    edited_fields: params.edited_fields,
    checks: params.checks,
  };
}

export async function insertInvoiceDecision(
  params: InsertInvoiceParams,
): Promise<StoredInvoiceSummary> {
  const payload = buildInvoiceInsertPayload(params);

  const rows = await runQuery(
    `INSERT INTO invoices (
       file_hash,
       file_name,
       vendor_name,
       vendor_name_normalised,
       invoice_number,
       invoice_number_normalised,
       invoice_date,
       total_pence,
       currency,
       status,
       decision,
       decision_reason,
       decided_by,
       bank_details_hash,
       bank_account_last4,
       bank_override_note,
       bank_override_approver,
       original_extraction,
       final_values,
       edited_fields,
       checks
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
       $18::jsonb, $19::jsonb, $20::jsonb, $21::jsonb
     )
     RETURNING id, created_at, decided_at, file_hash, file_name,
               vendor_name, vendor_name_normalised,
               invoice_number, invoice_number_normalised,
               invoice_date, total_pence, currency,
               status, decision, decision_reason, decided_by,
               bank_details_hash, bank_account_last4,
               bank_override_note, bank_override_approver`,
    [
      payload.file_hash,
      payload.file_name,
      payload.vendor_name,
      payload.vendor_name_normalised,
      payload.invoice_number,
      payload.invoice_number_normalised,
      payload.invoice_date,
      payload.total_pence,
      payload.currency,
      payload.status,
      payload.decision,
      payload.decision_reason,
      payload.decided_by,
      payload.bank_details_hash,
      payload.bank_account_last4,
      payload.bank_override_note,
      payload.bank_override_approver,
      JSON.stringify(payload.original_extraction),
      JSON.stringify(payload.final_values),
      JSON.stringify(payload.edited_fields),
      JSON.stringify(payload.checks),
    ],
  );

  return mapSummaryRow(rows[0]);
}

export async function listInvoices(filters: {
  status?: TriageStatus;
  decision?: InvoiceDecision;
}): Promise<StoredInvoiceSummary[]> {
  const rows = await runQuery(
    `SELECT id, created_at, decided_at, file_hash, file_name,
            vendor_name, vendor_name_normalised,
            invoice_number, invoice_number_normalised,
            invoice_date, total_pence, currency,
            status, decision, decision_reason, decided_by,
            bank_details_hash, bank_account_last4,
            bank_override_note, bank_override_approver
       FROM invoices
      WHERE ($1::text IS NULL OR status = $1)
        AND ($2::text IS NULL OR decision = $2)
      ORDER BY decided_at DESC
      LIMIT 200`,
    [filters.status ?? null, filters.decision ?? null],
  );

  return rows.map(mapSummaryRow);
}

export async function getHistoryDashboardStats(): Promise<HistoryDashboardStats> {
  const rows = await runQuery(
    `SELECT
       COUNT(*)::int AS total_count,
       COUNT(*) FILTER (WHERE status = 'GREEN')::int AS green_count,
       COUNT(*) FILTER (WHERE status = 'AMBER')::int AS amber_count,
       COUNT(*) FILTER (WHERE status = 'RED')::int AS red_count,
       COUNT(*) FILTER (WHERE decision = 'approved')::int AS approved_count,
       COUNT(*) FILTER (WHERE decision = 'rejected')::int AS rejected_count,
       COUNT(*) FILTER (
         WHERE EXISTS (
           SELECT 1 FROM jsonb_array_elements(checks) AS c
            WHERE c->>'id' LIKE 'duplicate_%'
         )
       )::int AS duplicates_caught,
       COALESCE(SUM(jsonb_array_length(edited_fields)), 0)::int AS fields_edited
     FROM invoices`,
    [],
  );

  const row = rows[0] ?? {};
  return {
    totalCount: Number(row.total_count ?? 0),
    byStatus: {
      GREEN: Number(row.green_count ?? 0),
      AMBER: Number(row.amber_count ?? 0),
      RED: Number(row.red_count ?? 0),
    },
    byDecision: {
      approved: Number(row.approved_count ?? 0),
      rejected: Number(row.rejected_count ?? 0),
    },
    duplicatesCaught: Number(row.duplicates_caught ?? 0),
    fieldsEdited: Number(row.fields_edited ?? 0),
  };
}

export async function listApprovedInvoicesForExport(
  status?: TriageStatus,
): Promise<ApprovedExportRow[]> {
  const rows = await runQuery(
    `SELECT vendor_name, invoice_number, invoice_date, total_pence,
            decided_by, decided_at, final_values
       FROM invoices
      WHERE decision = 'approved'
        AND ($1::text IS NULL OR status = $1)
      ORDER BY decided_at DESC`,
    [status ?? null],
  );

  return rows.map((row) => ({
    vendor_name: row.vendor_name === null ? null : String(row.vendor_name),
    invoice_number:
      row.invoice_number === null ? null : String(row.invoice_number),
    invoice_date: row.invoice_date === null ? null : String(row.invoice_date),
    total_pence: row.total_pence === null ? null : Number(row.total_pence),
    decided_by: String(row.decided_by),
    decided_at: toIsoString(row.decided_at),
    final_values: row.final_values as ExtractedInvoice,
  }));
}

export async function getInvoiceById(
  id: string,
): Promise<StoredInvoiceDetail | null> {
  const rows = await runQuery(
    `SELECT id, created_at, decided_at, file_hash, file_name,
            vendor_name, vendor_name_normalised,
            invoice_number, invoice_number_normalised,
            invoice_date, total_pence, currency,
            status, decision, decision_reason, decided_by,
            bank_details_hash, bank_account_last4,
            bank_override_note, bank_override_approver,
            original_extraction, final_values, edited_fields, checks
       FROM invoices
      WHERE id = $1`,
    [id],
  );

  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    ...mapSummaryRow(row),
    original_extraction: row.original_extraction as ExtractedInvoice,
    final_values: row.final_values as ExtractedInvoice,
    edited_fields: (row.edited_fields ?? []) as FieldChange[],
    checks: (row.checks ?? []) as ValidationCheck[],
  };
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!process.env.DATABASE_URL?.trim()) {
    return { ok: false, message: "DATABASE_URL is not set." };
  }
  try {
    await runQuery("SELECT 1 AS ok", []);
    return { ok: true, message: "Connected to Postgres." };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error ? err.message : "Database connection failed.",
    };
  }
}
