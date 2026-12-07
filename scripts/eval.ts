import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { extractInvoiceWithOptionalSecondOpinion } from "@/lib/gemini";
import { toPence } from "@/lib/money";
import { normaliseInvoiceNumber, normaliseVendor } from "@/lib/normalise";
import type { ExistingInvoiceRecord } from "@/lib/types";
import { validateInvoice } from "@/lib/validate";

interface TrueValueEntry {
  scenario: number;
  file: string;
  format: "pdf" | "png";
  expected_status: string;
  expected_reason?: string;
  is_invoice: boolean;
  document_type: string | null;
  vendor_name: string | null;
  vendor_address: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  invoice_date_raw: string | null;
  due_date: string | null;
  due_date_raw: string | null;
  currency: string | null;
  po_number: string | null;
  line_items: Array<{
    description: string | null;
    quantity: number | null;
    unit_price: number | null;
    line_total: number | null;
  }>;
  subtotal: number | null;
  tax_amount: number | null;
  tax_rate: number | null;
  total: number | null;
}

interface MismatchRow {
  file: string;
  field: string;
  trueValue: string;
  extractedValue: string;
}

interface FailureRow {
  file: string;
  error: string;
}

const TRACKED_FIELDS = [
  "is_invoice",
  "vendor_name",
  "vendor_address",
  "invoice_number",
  "invoice_date",
  "due_date",
  "currency",
  "po_number",
  "subtotal",
  "tax_amount",
  "tax_rate",
  "total",
  "line_items.length",
] as const;

function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function normStr(val: string | null | undefined): string {
  return (val ?? "").trim();
}

function fmt(val: unknown): string {
  if (val === null || val === undefined) return "null";
  return String(val);
}

function escapeMd(val: string): string {
  return val.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * Evaluation runner in strict DRY-RUN mode:
 * Never connects or writes to PostgreSQL. Duplicate checks run against an
 * in-memory list of previously evaluated files in the same run.
 */
async function main() {
  loadDotEnvLocal();

  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.error(
      "Error: GEMINI_API_KEY is not set. Add it to .env.local or export it before running eval.",
    );
    process.exit(1);
  }

  const testDir = path.resolve(process.cwd(), "test-invoices");
  const trueValuesPath = path.join(testDir, "true-values.json");
  const trueValues = JSON.parse(
    fs.readFileSync(trueValuesPath, "utf8"),
  ) as { invoices: TrueValueEntry[] };

  const mismatches: MismatchRow[] = [];
  const failures: FailureRow[] = [];
  const summaryRows: Array<{
    scenario: number;
    file: string;
    expectedStatus: string;
    actualStatus: string;
    wrongFields: string[];
    notes: string;
  }> = [];

  const fieldStats = new Map<string, { matched: number; total: number }>(
    TRACKED_FIELDS.map((f) => [f, { matched: 0, total: 0 }]),
  );

  // In-memory dry-run history (never writes to production DB)
  const dryRunHistory: ExistingInvoiceRecord[] = [];
  let totalFieldsCompared = 0;
  let totalFieldsMatched = 0;
  let usedModel = "";

  for (const entry of trueValues.invoices) {
    const filePath = path.join(testDir, entry.file);
    const buffer = fs.readFileSync(filePath);
    const mimeType =
      entry.format === "pdf" ? "application/pdf" : "image/png";
    const fileHash = createHash("sha256").update(buffer).digest("hex");

    console.info(`Evaluating #${entry.scenario} (${entry.file}) [dry-run]...`);

    try {
      const { extraction, model, secondOpinionChecks } =
        await extractInvoiceWithOptionalSecondOpinion({ buffer, mimeType });
      usedModel = model;

      const validation = validateInvoice(extraction, {
        today: new Date(),
        fileHash,
        existingInvoices: dryRunHistory,
        secondOpinionChecks,
      });

      const wrongFields: string[] = [];

      const compareField = (
        field: (typeof TRACKED_FIELDS)[number],
        expected: unknown,
        actual: unknown,
        equalFn: () => boolean,
      ) => {
        totalFieldsCompared += 1;
        const stat = fieldStats.get(field)!;
        stat.total += 1;

        if (equalFn()) {
          totalFieldsMatched += 1;
          stat.matched += 1;
        } else {
          wrongFields.push(field);
          mismatches.push({
            file: entry.file,
            field,
            trueValue: fmt(expected),
            extractedValue: fmt(actual),
          });
        }
      };

      compareField(
        "is_invoice",
        entry.is_invoice,
        extraction.is_invoice,
        () => entry.is_invoice === extraction.is_invoice,
      );
      compareField(
        "vendor_name",
        entry.vendor_name,
        extraction.vendor_name,
        () => normStr(entry.vendor_name) === normStr(extraction.vendor_name),
      );
      compareField(
        "vendor_address",
        entry.vendor_address,
        extraction.vendor_address,
        () => normStr(entry.vendor_address) === normStr(extraction.vendor_address),
      );
      compareField(
        "invoice_number",
        entry.invoice_number,
        extraction.invoice_number,
        () => normStr(entry.invoice_number) === normStr(extraction.invoice_number),
      );
      compareField(
        "invoice_date",
        entry.invoice_date,
        extraction.invoice_date,
        () => normStr(entry.invoice_date) === normStr(extraction.invoice_date),
      );
      compareField(
        "due_date",
        entry.due_date,
        extraction.due_date,
        () => normStr(entry.due_date) === normStr(extraction.due_date),
      );
      compareField(
        "currency",
        entry.currency,
        extraction.currency,
        () =>
          normStr(entry.currency).toUpperCase() ===
          normStr(extraction.currency).toUpperCase(),
      );
      compareField(
        "po_number",
        entry.po_number,
        extraction.po_number,
        () => normStr(entry.po_number) === normStr(extraction.po_number),
      );
      compareField(
        "subtotal",
        entry.subtotal,
        extraction.subtotal,
        () => toPence(entry.subtotal) === toPence(extraction.subtotal),
      );
      compareField(
        "tax_amount",
        entry.tax_amount,
        extraction.tax_amount,
        () => toPence(entry.tax_amount) === toPence(extraction.tax_amount),
      );
      compareField(
        "tax_rate",
        entry.tax_rate,
        extraction.tax_rate,
        () => (entry.tax_rate ?? null) === (extraction.tax_rate ?? null),
      );
      compareField(
        "total",
        entry.total,
        extraction.total,
        () => toPence(entry.total) === toPence(extraction.total),
      );
      compareField(
        "line_items.length",
        entry.line_items.length,
        extraction.line_items.length,
        () => entry.line_items.length === extraction.line_items.length,
      );

      // Record scenario #1 in memory only so scenario #3 tests duplicate Rule B end-to-end
      if (entry.scenario === 1) {
        dryRunHistory.push({
          id: "eval-dry-run-1",
          created_at: new Date().toISOString(),
          decided_at: new Date().toISOString(),
          file_hash: fileHash,
          file_name: entry.file,
          vendor_name: extraction.vendor_name,
          vendor_name_normalised: normaliseVendor(extraction.vendor_name),
          invoice_number: extraction.invoice_number,
          invoice_number_normalised: normaliseInvoiceNumber(
            extraction.invoice_number,
          ),
          invoice_date: extraction.invoice_date,
          total_pence: toPence(extraction.total),
          currency: extraction.currency,
          status: validation.status,
          decision: "approved",
          decided_by: "eval-dry-run",
        });
      }

      const expectedBase = entry.expected_status.split(" ")[0];
      const statusMismatchNote =
        !entry.expected_status.includes(validation.status) &&
        expectedBase !== validation.status
          ? `UNEXPECTED STATUS (expected ${entry.expected_status}, got ${validation.status}). `
          : "";

      summaryRows.push({
        scenario: entry.scenario,
        file: entry.file,
        expectedStatus: entry.expected_status,
        actualStatus: validation.status,
        wrongFields,
        notes:
          statusMismatchNote +
          (validation.checks.length > 0
            ? validation.checks.map((c) => `[${c.severity}] ${c.id}`).join("; ")
            : "All checks passed"),
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Unknown extraction error";
      failures.push({ file: entry.file, error: errorMsg });
      for (const f of TRACKED_FIELDS) {
        totalFieldsCompared += 1;
        fieldStats.get(f)!.total += 1;
      }
      summaryRows.push({
        scenario: entry.scenario,
        file: entry.file,
        expectedStatus: entry.expected_status,
        actualStatus: "ERROR",
        wrongFields: ["ALL (extraction failed)"],
        notes: `Extraction error: ${errorMsg}`,
      });
    }

    // Respect Gemini free-tier RPM limits between calls
    await new Promise((r) => setTimeout(r, 1500));
  }

  const overallPct =
    totalFieldsCompared > 0
      ? ((totalFieldsMatched / totalFieldsCompared) * 100).toFixed(1)
      : "0.0";

  const perFieldParts = TRACKED_FIELDS.map((field) => {
    const stat = fieldStats.get(field)!;
    const pct =
      stat.total > 0 ? Math.round((stat.matched / stat.total) * 100) : 0;
    return `${field}: ${pct}% (${stat.matched}/${stat.total})`;
  });

  const shortSummaryLine = `Summary (${summaryRows.length} synthetic invoices — caveats: synthetic test suite only, dry-run without DB writes): Overall ${overallPct}% (${totalFieldsMatched}/${totalFieldsCompared}) | ${perFieldParts.join(", ")}`;

  const lines: string[] = [
    "# Verification Log",
    "",
    `- **Run timestamp (UTC):** ${new Date().toISOString()}`,
    `- **Mode:** Dry-run (in-memory duplicate list only; zero database writes)`,
    `- **Model:** ${usedModel || "none (all failed)"}`,
    `- **Scope caveat:** 9 synthetic invoices`,
    `- **Overall field accuracy:** ${totalFieldsMatched}/${totalFieldsCompared} (${overallPct}%)`,
    `- **Summary:** ${shortSummaryLine}`,
    "",
    "## Per-File Status Summary",
    "",
    "| # | file | scenario | expected status | actual status | wrong fields | how checked | notes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const row of summaryRows) {
    const wrongText =
      row.wrongFields.length > 0 ? row.wrongFields.join(", ") : "none";
    lines.push(
      `| ${row.scenario} | ${escapeMd(row.file)} | Scenario ${row.scenario} | ${escapeMd(
        row.expectedStatus,
      )} | ${escapeMd(row.actualStatus)} | ${escapeMd(
        wrongText,
      )} | scripts/eval.ts (dry-run) | ${escapeMd(row.notes)} |`,
    );
  }

  lines.push("", "## Per-Field Accuracy (9 synthetic invoices)", "", "| field | matched | total | accuracy |", "| --- | --- | --- | --- |");
  for (const field of TRACKED_FIELDS) {
    const stat = fieldStats.get(field)!;
    const pct =
      stat.total > 0 ? ((stat.matched / stat.total) * 100).toFixed(1) : "0.0";
    lines.push(`| ${field} | ${stat.matched} | ${stat.total} | ${pct}% |`);
  }

  lines.push("", "## Field-Level Mismatches (True Value vs Extracted Value)", "");

  if (mismatches.length === 0) {
    lines.push("No field-level mismatches detected across evaluated files.");
  } else {
    lines.push("| file | field | true value | extracted value |");
    lines.push("| --- | --- | --- | --- |");
    for (const m of mismatches) {
      lines.push(
        `| ${escapeMd(m.file)} | ${escapeMd(m.field)} | ${escapeMd(
          m.trueValue,
        )} | ${escapeMd(m.extractedValue)} |`,
      );
    }
  }

  if (failures.length > 0) {
    lines.push("", "## Extraction Failures / Errors", "", "| file | error |", "| --- | --- |");
    for (const f of failures) {
      lines.push(`| ${escapeMd(f.file)} | ${escapeMd(f.error)} |`);
    }
  }

  lines.push("");

  const outPath = path.resolve(process.cwd(), "VERIFICATION_LOG.md");
  fs.writeFileSync(outPath, lines.join("\n"), "utf8");
  console.info(shortSummaryLine);
  console.info("Wrote VERIFICATION_LOG.md (dry-run; no DB writes).");
}

main().catch((err) => {
  console.error("Eval script failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
