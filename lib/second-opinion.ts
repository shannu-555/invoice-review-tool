import { toPence } from "@/lib/money";
import { normaliseInvoiceNumber, normaliseVendor } from "@/lib/normalise";
import type { ExtractedInvoice, ValidationCheck } from "@/lib/types";

/**
 * Compares the primary extraction against a second independent extraction on the
 * three highest-impact fields (vendor_name, invoice_number, total).
 * Disagreements produce AMBER warnings so a clerk verifies the field manually.
 */
export function compareSecondOpinion(
  primary: ExtractedInvoice,
  secondary: ExtractedInvoice,
): ValidationCheck[] {
  const checks: ValidationCheck[] = [];

  const v1 = normaliseVendor(primary.vendor_name);
  const v2 = normaliseVendor(secondary.vendor_name);
  if (v1 !== v2 && (primary.vendor_name || secondary.vendor_name)) {
    checks.push({
      id: "second_opinion_vendor_mismatch",
      severity: "warning",
      field: "vendor_name",
      message: `Second-opinion extraction disagreed on vendor name ("${
        primary.vendor_name ?? "null"
      }" vs "${secondary.vendor_name ?? "null"}").`,
    });
  }

  const n1 = normaliseInvoiceNumber(primary.invoice_number);
  const n2 = normaliseInvoiceNumber(secondary.invoice_number);
  if (n1 !== n2 && (primary.invoice_number || secondary.invoice_number)) {
    checks.push({
      id: "second_opinion_invoice_number_mismatch",
      severity: "warning",
      field: "invoice_number",
      message: `Second-opinion extraction disagreed on invoice number ("${
        primary.invoice_number ?? "null"
      }" vs "${secondary.invoice_number ?? "null"}").`,
    });
  }

  const t1 = toPence(primary.total);
  const t2 = toPence(secondary.total);
  if (t1 !== t2) {
    checks.push({
      id: "second_opinion_total_mismatch",
      severity: "warning",
      field: "total",
      message: `Second-opinion extraction disagreed on total (${
        primary.total ?? "null"
      } vs ${secondary.total ?? "null"}).`,
    });
  }

  return checks;
}
