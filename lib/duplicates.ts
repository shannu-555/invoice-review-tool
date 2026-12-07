import { formatMoney, toPence } from "@/lib/money";
import { normaliseInvoiceNumber, normaliseVendor } from "@/lib/normalise";
import type {
  ExistingInvoiceRecord,
  ExtractedInvoice,
  ValidationCheck,
} from "@/lib/types";

function formatProcessedDate(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return "unknown date";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(isoTimestamp.trim());
  if (match) return match[1];
  const parsed = new Date(isoTimestamp);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return isoTimestamp;
}

function normaliseIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const uk = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (uk) {
    return `${uk[3]}-${uk[2].padStart(2, "0")}-${uk[1].padStart(2, "0")}`;
  }
  return null;
}

function describePreviousRecord(prev: ExistingInvoiceRecord): string {
  const vendor = prev.vendor_name?.trim() || "unknown supplier";
  const invNum = prev.invoice_number?.trim() || "no invoice number";
  const processedDate = formatProcessedDate(prev.decided_at || prev.created_at);
  const decisionText =
    prev.decision === "rejected"
      ? `previously rejected by ${prev.decided_by}`
      : `approved by ${prev.decided_by}`;

  return `${vendor} (${invNum}), processed on ${processedDate} (${decisionText})`;
}

/**
 * Pure duplicate detection against previously stored invoice records.
 * Performs no database or network calls.
 */
export function detectDuplicates(
  current: {
    invoice: ExtractedInvoice;
    fileHash?: string | null;
  },
  existingInvoices: ReadonlyArray<ExistingInvoiceRecord>,
): ValidationCheck[] {
  if (!existingInvoices || existingInvoices.length === 0) {
    return [];
  }

  const checks: ValidationCheck[] = [];
  const currentHash = current.fileHash?.trim() || "";
  const currentVendorNorm = normaliseVendor(current.invoice.vendor_name);
  const currentInvNorm = normaliseInvoiceNumber(current.invoice.invoice_number);
  const currentTotalPence = toPence(current.invoice.total);
  const currentDateIso = normaliseIsoDate(current.invoice.invoice_date);

  for (const prev of existingInvoices) {
    const prevDesc = describePreviousRecord(prev);

    // Rule A (RED): Exact file hash match
    if (currentHash && prev.file_hash && currentHash === prev.file_hash) {
      checks.push({
        id: `duplicate_exact_file_${prev.id}`,
        severity: "error",
        field: "invoice_number",
        message: `Exact file duplicate: this file matches ${prevDesc}.`,
      });
      continue;
    }

    // Rule B (RED): Same normalised vendor + same normalised invoice number
    if (
      currentVendorNorm &&
      prev.vendor_name_normalised &&
      currentInvNorm &&
      prev.invoice_number_normalised &&
      currentVendorNorm === prev.vendor_name_normalised &&
      currentInvNorm === prev.invoice_number_normalised
    ) {
      checks.push({
        id: `duplicate_same_invoice_number_${prev.id}`,
        severity: "error",
        field: "invoice_number",
        message: `Same invoice number duplicate: matches ${prevDesc}.`,
      });
      continue;
    }

    // Rule C (AMBER): Same normalised vendor + same total + same invoice date, different invoice number
    const prevDateIso = normaliseIsoDate(prev.invoice_date);
    if (
      currentVendorNorm &&
      prev.vendor_name_normalised &&
      currentVendorNorm === prev.vendor_name_normalised &&
      currentTotalPence !== null &&
      prev.total_pence !== null &&
      currentTotalPence === prev.total_pence &&
      currentDateIso !== null &&
      prevDateIso !== null &&
      currentDateIso === prevDateIso &&
      currentInvNorm !== prev.invoice_number_normalised
    ) {
      checks.push({
        id: `duplicate_possible_${prev.id}`,
        severity: "warning",
        field: "total",
        message: `Possible duplicate: same supplier, total (${formatMoney(
          currentTotalPence,
          current.invoice.currency,
        )}), and invoice date (${currentDateIso}) as ${prevDesc}, but a different invoice number.`,
      });
    }
  }

  return checks;
}
