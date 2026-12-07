import { detectBankDetailChange } from "@/lib/bank";
import { detectDuplicates } from "@/lib/duplicates";
import {
  formatMoney,
  multiplyQuantityByPence,
  toPence,
} from "@/lib/money";
import { normaliseInvoiceNumber } from "@/lib/normalise";
import type {
  CheckSeverity,
  ExistingInvoiceRecord,
  ExtractedInvoice,
  FieldConfidence,
  TriageStatus,
  ValidationCheck,
  ValidationResult,
} from "@/lib/types";

export { formatMoney, multiplyQuantityByPence, toPence };
export type {
  CheckSeverity,
  ExistingInvoiceRecord,
  TriageStatus,
  ValidationCheck,
  ValidationResult,
};

export interface ValidateContext {
  today?: Date;
  fileHash?: string | null;
  existingInvoices?: ReadonlyArray<ExistingInvoiceRecord>;
  duplicateCheckSkipped?: boolean;
  secondOpinionChecks?: ReadonlyArray<ValidationCheck>;
  bankDetailsHash?: string | null;
  bankAccountLast4?: string | null;
}

const FIELD_LABELS: Record<keyof FieldConfidence, string> = {
  vendor_name: "Vendor name",
  vendor_address: "Vendor address",
  invoice_number: "Invoice number",
  invoice_date: "Invoice date",
  due_date: "Due date",
  currency: "Currency",
  po_number: "PO number",
  line_items: "Line items",
  subtotal: "Subtotal",
  tax_amount: "Tax amount",
  tax_rate: "Tax rate",
  total: "Total",
};

const REQUIRED_FIELDS: ReadonlyArray<{
  key: "vendor_name" | "invoice_number" | "invoice_date" | "total" | "currency";
  label: string;
}> = [
  { key: "vendor_name", label: "Vendor name" },
  { key: "invoice_number", label: "Invoice number" },
  { key: "invoice_date", label: "Invoice date" },
  { key: "total", label: "Total" },
  { key: "currency", label: "Currency" },
];

interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  iso: string;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function makeCalendarDate(year: number, month: number, day: number): CalendarDate | null {
  if (!isValidYmd(year, month, day)) return null;
  const iso = `${year.toString().padStart(4, "0")}-${month
    .toString()
    .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
  return { year, month, day, iso };
}

/**
 * Parses either ISO YYYY-MM-DD or UK DD/MM/YYYY (or DD-MM-YYYY / DD.MM.YYYY).
 */
export function parseCalendarDate(raw: string | null | undefined): CalendarDate | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    return makeCalendarDate(year, month, day);
  }

  const ukMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (ukMatch) {
    const day = Number.parseInt(ukMatch[1], 10);
    const month = Number.parseInt(ukMatch[2], 10);
    const year = Number.parseInt(ukMatch[3], 10);
    return makeCalendarDate(year, month, day);
  }

  return null;
}

function dateToCalendar(date: Date): CalendarDate {
  // Respect UTC midnight Dates (e.g. new Date("2025-06-15")) across all timezones,
  // while preserving local calendar dates for local Date constructors.
  const isUtcMidnight =
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0;

  const year = isUtcMidnight ? date.getUTCFullYear() : date.getFullYear();
  const month = (isUtcMidnight ? date.getUTCMonth() : date.getMonth()) + 1;
  const day = isUtcMidnight ? date.getUTCDate() : date.getDate();

  return makeCalendarDate(year, month, day)!;
}

function compareCalendarDates(a: CalendarDate, b: CalendarDate): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function subtractTwelveMonths(date: CalendarDate): CalendarDate {
  const targetYear = date.year - 1;
  // Handle Feb 29 -> Feb 28 in non-leap year.
  const lastDayOfMonth = new Date(Date.UTC(targetYear, date.month, 0)).getUTCDate();
  const clampedDay = Math.min(date.day, lastDayOfMonth);
  return makeCalendarDate(targetYear, date.month, clampedDay)!;
}

/**
 * Checks if a raw printed date string like "03/04/2025" is ambiguous between
 * DD/MM and MM/DD (both numeric parts <= 12 and not equal).
 */
export function detectAmbiguousNumericDate(raw: string | null | undefined): {
  isAmbiguous: boolean;
  assumedUkIso: string | null;
} {
  if (!raw) return { isAmbiguous: false, assumedUkIso: null };
  const match = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\s*$/.exec(raw);
  if (!match) return { isAmbiguous: false, assumedUkIso: null };

  const first = Number.parseInt(match[1], 10);
  const second = Number.parseInt(match[2], 10);
  let year = Number.parseInt(match[3], 10);
  if (match[3].length === 2) {
    year += 2000;
  }

  if (first >= 1 && first <= 12 && second >= 1 && second <= 12 && first !== second) {
    const assumed = makeCalendarDate(year, second, first);
    return { isAmbiguous: true, assumedUkIso: assumed?.iso ?? null };
  }

  return { isAmbiguous: false, assumedUkIso: null };
}

function hasNonEmptyText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function formatQuantity(qty: number): string {
  return Number.isInteger(qty) ? qty.toString() : qty.toString();
}

export function computeTriageStatus(checks: ReadonlyArray<ValidationCheck>): TriageStatus {
  if (checks.some((c) => c.severity === "error")) return "RED";
  if (checks.some((c) => c.severity === "warning")) return "AMBER";
  return "GREEN";
}

/**
 * Pure, deterministic validation of an extracted supplier invoice.
 * Performs no AI calls, network calls, or duplicate DB checks.
 */
export function validateInvoice(
  invoice: ExtractedInvoice,
  context: ValidateContext = {},
): ValidationResult {
  const checks: ValidationCheck[] = [];
  const currency = invoice.currency;
  const today = dateToCalendar(context.today ?? new Date());

  // 8. Document-is-not-an-invoice check
  if (invoice.is_invoice === false) {
    const detected = hasNonEmptyText(invoice.document_type)
      ? invoice.document_type!.trim()
      : "non-invoice document";
    const generalNote = hasNonEmptyText(invoice.notes?.general)
      ? ` ${invoice.notes.general!.trim()}`
      : "";
    checks.push({
      id: "not_an_invoice",
      severity: "error",
      field: "document_type",
      message: `Document does not appear to be a supplier invoice (detected: ${detected}).${generalNote}`,
    });
  }

  // 1. Required fields present (missing required fields produce AMBER warnings)
  for (const req of REQUIRED_FIELDS) {
    if (req.key === "total") {
      if (toPence(invoice.total) === null) {
        checks.push({
          id: `missing_required_${req.key}`,
          severity: "warning",
          field: req.key,
          message: `Required field "${req.label}" is missing or invalid.`,
        });
      }
    } else if (!hasNonEmptyText(invoice[req.key])) {
      checks.push({
        id: `missing_required_${req.key}`,
        severity: "warning",
        field: req.key,
        message: `Required field "${req.label}" is missing.`,
      });
    }
  }

  // 1b. Non-GBP currency warning
  if (hasNonEmptyText(currency) && currency!.trim().toUpperCase() !== "GBP") {
    const code = currency!.trim().toUpperCase();
    checks.push({
      id: "non_gbp_currency",
      severity: "warning",
      field: "currency",
      message: `Invoice currency is ${code} rather than GBP. Check exchange rate and foreign payment rules.`,
    });
  }

  // 4. Line item arithmetic: quantity * unit_price = line_total (1p tolerance)
  const lineItems = Array.isArray(invoice.line_items) ? invoice.line_items : [];
  let lineItemsSumPence = 0;
  let countedLineTotals = 0;

  lineItems.forEach((item, index) => {
    const lineNum = index + 1;
    const desc = hasNonEmptyText(item.description)
      ? ` (${item.description!.trim()})`
      : "";
    const unitPence = toPence(item.unit_price);
    const lineTotalPence = toPence(item.line_total);

    if (
      (unitPence !== null && unitPence < 0) ||
      (lineTotalPence !== null && lineTotalPence < 0)
    ) {
      checks.push({
        id: `negative_line_item_${lineNum}`,
        severity: "warning",
        field: `line_items[${index}]`,
        message: `Line ${lineNum}${desc} has a negative amount. This looks like a credit note.`,
      });
    }

    if (lineTotalPence !== null) {
      lineItemsSumPence += lineTotalPence;
      countedLineTotals += 1;
    } else {
      checks.push({
        id: `line_item_missing_total_${lineNum}`,
        severity: "warning",
        field: `line_items[${index}]`,
        message: `Line ${lineNum}${desc} is missing a line total.`,
      });
    }

    if (
      item.quantity !== null &&
      item.quantity !== undefined &&
      Number.isFinite(item.quantity) &&
      unitPence !== null &&
      lineTotalPence !== null
    ) {
      const expectedLinePence = multiplyQuantityByPence(item.quantity, unitPence);
      if (expectedLinePence !== null) {
        const diff = Math.abs(expectedLinePence - lineTotalPence);
        if (diff > 1) {
          checks.push({
            id: `line_item_math_${lineNum}`,
            severity: "error",
            field: `line_items[${index}]`,
            message: `Line ${lineNum}${desc}: ${formatQuantity(item.quantity)} × ${formatMoney(
              unitPence,
              currency,
            )} = ${formatMoney(expectedLinePence, currency)}, but line total says ${formatMoney(
              lineTotalPence,
              currency,
            )}.`,
          });
        }
      }
    }
  });

  // 2. Line item totals sum to subtotal (1p tolerance)
  const subtotalPence = toPence(invoice.subtotal);
  const taxPence = toPence(invoice.tax_amount);
  const totalPence = toPence(invoice.total);

  if (subtotalPence !== null && subtotalPence < 0) {
    checks.push({
      id: "negative_subtotal",
      severity: "warning",
      field: "subtotal",
      message: `Subtotal is negative (${formatMoney(subtotalPence, currency)}). This looks like a credit note.`,
    });
  }
  if (taxPence !== null && taxPence < 0) {
    checks.push({
      id: "negative_tax_amount",
      severity: "warning",
      field: "tax_amount",
      message: `Tax amount is negative (${formatMoney(taxPence, currency)}). This looks like a credit note.`,
    });
  }
  if (totalPence !== null && totalPence < 0) {
    checks.push({
      id: "negative_total",
      severity: "warning",
      field: "total",
      message: `Invoice total is negative (${formatMoney(totalPence, currency)}). This looks like a credit note.`,
    });
  }

  if (lineItems.length > 0 && countedLineTotals > 0) {
    if (subtotalPence !== null) {
      const diff = Math.abs(lineItemsSumPence - subtotalPence);
      if (diff > 1) {
        checks.push({
          id: "line_items_subtotal_mismatch",
          severity: "error",
          field: "subtotal",
          message: `Line items total ${formatMoney(
            lineItemsSumPence,
            currency,
          )} but invoice subtotal says ${formatMoney(
            subtotalPence,
            currency,
          )}. Check for possible discounts, shipping, or deposits.`,
        });
      }
    } else if (taxPence === null && totalPence !== null) {
      const diff = Math.abs(lineItemsSumPence - totalPence);
      if (diff > 1) {
        checks.push({
          id: "line_items_total_mismatch",
          severity: "error",
          field: "total",
          message: `Line items total ${formatMoney(
            lineItemsSumPence,
            currency,
          )} but invoice total says ${formatMoney(
            totalPence,
            currency,
          )}. Check for possible discounts, shipping, or deposits.`,
        });
      }
    }
  }

  // 3. subtotal + tax_amount = total (1p tolerance)
  if (subtotalPence !== null && totalPence !== null) {
    if (taxPence !== null) {
      const expectedTotalPence = subtotalPence + taxPence;
      const diff = Math.abs(expectedTotalPence - totalPence);
      if (diff > 1) {
        checks.push({
          id: "subtotal_tax_total_mismatch",
          severity: "error",
          field: "total",
          message: `Subtotal (${formatMoney(subtotalPence, currency)}) plus tax (${formatMoney(
            taxPence,
            currency,
          )}) equals ${formatMoney(expectedTotalPence, currency)}, but invoice total says ${formatMoney(
            totalPence,
            currency,
          )}. Check for possible discounts, shipping, or deposits.`,
        });
      }
    } else if (Math.abs(subtotalPence - totalPence) > 1) {
      checks.push({
        id: "subtotal_total_mismatch_missing_tax",
        severity: "error",
        field: "tax_amount",
        message: `Subtotal is ${formatMoney(subtotalPence, currency)} and invoice total is ${formatMoney(
          totalPence,
          currency,
        )}, but tax amount is missing. Check for possible discounts, shipping, or deposits.`,
      });
    }
  }

  // 9. Tax rate sanity: warn if tax_amount / subtotal is not about 0%, 5% or 20%
  if (subtotalPence !== null && subtotalPence > 0 && taxPence !== null) {
    const allowedRates = [0, 5, 20] as const;
    // Allow 1% of subtotal (minimum 2p) tolerance for per-line rounding differences
    const tolerancePence = Math.max(2, Math.round(subtotalPence / 100));
    const matchesStandardRate = allowedRates.some((rate) => {
      const expectedTax = Math.round((subtotalPence * rate) / 100);
      return Math.abs(taxPence - expectedTax) <= tolerancePence;
    });

    if (!matchesStandardRate) {
      const effectiveBps = Math.round((taxPence * 10_000) / subtotalPence);
      const effectivePct = (effectiveBps / 100).toFixed(1);
      checks.push({
        id: "unexpected_tax_rate",
        severity: "warning",
        field: "tax_amount",
        message: `Tax amount ${formatMoney(taxPence, currency)} is ${effectivePct}% of subtotal ${formatMoney(
          subtotalPence,
          currency,
        )}, which does not match standard UK VAT rates (0%, 5%, or 20%).`,
      });
    }
  }

  // 5 & 6. Date checks and ambiguous DD/MM vs MM/DD detection
  const parsedInvoiceDate = parseCalendarDate(invoice.invoice_date);
  if (hasNonEmptyText(invoice.invoice_date) && !parsedInvoiceDate) {
    checks.push({
      id: "invalid_invoice_date",
      severity: "error",
      field: "invoice_date",
      message: `Invoice date "${invoice.invoice_date}" is not a valid calendar date.`,
    });
  } else if (parsedInvoiceDate) {
    if (compareCalendarDates(parsedInvoiceDate, today) > 0) {
      checks.push({
        id: "future_invoice_date",
        severity: "error",
        field: "invoice_date",
        message: `Invoice date ${parsedInvoiceDate.iso} is in the future (today is ${today.iso}).`,
      });
    }

    const twelveMonthsAgo = subtractTwelveMonths(today);
    if (compareCalendarDates(parsedInvoiceDate, twelveMonthsAgo) < 0) {
      checks.push({
        id: "stale_invoice_date",
        severity: "warning",
        field: "invoice_date",
        message: `Invoice date ${parsedInvoiceDate.iso} is more than 12 months old.`,
      });
    }
  }

  const rawInvoiceDateForAmbiguity = hasNonEmptyText(invoice.invoice_date_raw)
    ? invoice.invoice_date_raw
    : invoice.invoice_date;
  const invoiceDateAmbiguity = detectAmbiguousNumericDate(rawInvoiceDateForAmbiguity);
  if (invoiceDateAmbiguity.isAmbiguous) {
    checks.push({
      id: "ambiguous_invoice_date",
      severity: "warning",
      field: "invoice_date",
      message: `Invoice date "${rawInvoiceDateForAmbiguity?.trim()}" is ambiguous (DD/MM vs MM/DD). Assumed UK DD/MM format${
        invoiceDateAmbiguity.assumedUkIso ? ` (${invoiceDateAmbiguity.assumedUkIso})` : ""
      }.`,
    });
  }

  const parsedDueDate = parseCalendarDate(invoice.due_date);
  if (hasNonEmptyText(invoice.due_date) && !parsedDueDate) {
    checks.push({
      id: "invalid_due_date",
      severity: "error",
      field: "due_date",
      message: `Due date "${invoice.due_date}" is not a valid calendar date.`,
    });
  } else if (!hasNonEmptyText(invoice.due_date) && hasNonEmptyText(invoice.due_date_raw)) {
    checks.push({
      id: "unparsed_due_date",
      severity: "warning",
      field: "due_date",
      message: `Due date "${invoice.due_date_raw?.trim()}" could not be parsed as a valid date.`,
    });
  } else if (parsedDueDate && parsedInvoiceDate) {
    const cmp = compareCalendarDates(parsedDueDate, parsedInvoiceDate);
    if (cmp < 0) {
      checks.push({
        id: "due_date_before_invoice_date",
        severity: "error",
        field: "due_date",
        message: `Due date ${parsedDueDate.iso} is before invoice date ${parsedInvoiceDate.iso}.`,
      });
    } else if (cmp === 0) {
      checks.push({
        id: "due_date_not_after_invoice_date",
        severity: "warning",
        field: "due_date",
        message: `Due date ${parsedDueDate.iso} is the same as invoice date (expected after ${parsedInvoiceDate.iso}).`,
      });
    }
  }

  const rawDueDateForAmbiguity = hasNonEmptyText(invoice.due_date_raw)
    ? invoice.due_date_raw
    : invoice.due_date;
  const dueDateAmbiguity = detectAmbiguousNumericDate(rawDueDateForAmbiguity);
  if (dueDateAmbiguity.isAmbiguous) {
    checks.push({
      id: "ambiguous_due_date",
      severity: "warning",
      field: "due_date",
      message: `Due date "${rawDueDateForAmbiguity?.trim()}" is ambiguous (DD/MM vs MM/DD). Assumed UK DD/MM format${
        dueDateAmbiguity.assumedUkIso ? ` (${dueDateAmbiguity.assumedUkIso})` : ""
      }.`,
    });
  }

  // 7. Low-confidence fields produce a warning with the model's note
  if (invoice.confidence) {
    (Object.keys(FIELD_LABELS) as Array<keyof FieldConfidence>).forEach((field) => {
      if (invoice.confidence[field] === "low") {
        const note = invoice.notes?.[field];
        const noteSuffix = hasNonEmptyText(note)
          ? note!.trim()
          : "Model flagged low confidence with no additional note.";
        checks.push({
          id: `low_confidence_${field}`,
          severity: "warning",
          field,
          message: `Low confidence on ${FIELD_LABELS[field]}: ${noteSuffix}`,
        });
      }
    });
  }

  // 10. Duplicate detection & bank detail change alert
  if (context.duplicateCheckSkipped) {
    checks.push({
      id: "duplicate_check_skipped",
      severity: "warning",
      field: "invoice_number",
      message:
        "Duplicate check was skipped because the database is unavailable. Verify this invoice has not already been paid before approving.",
    });
  } else if (context.existingInvoices && context.existingInvoices.length > 0) {
    const duplicateChecks = detectDuplicates(
      { invoice, fileHash: context.fileHash },
      context.existingInvoices,
    );
    checks.push(...duplicateChecks);

    const bankChecks = detectBankDetailChange(invoice, context.existingInvoices, {
      bankDetailsHash: context.bankDetailsHash,
      bankAccountLast4: context.bankAccountLast4,
    });
    checks.push(...bankChecks);
  }

  // 11. Second-opinion extraction disagreements (AMBER warnings)
  if (context.secondOpinionChecks && context.secondOpinionChecks.length > 0) {
    checks.push(...context.secondOpinionChecks);
  }

  // 12. Source-text consistency check for key fields (invoice_number, total)
  if (
    hasNonEmptyText(invoice.invoice_number) &&
    hasNonEmptyText(invoice.source_text?.invoice_number)
  ) {
    const rawInv = invoice.invoice_number!.trim();
    const rawSrc = invoice.source_text!.invoice_number!.trim();
    const invClean = rawInv.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const srcClean = rawSrc.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const invNorm = normaliseInvoiceNumber(rawInv);
    const srcTokensNorm = rawSrc
      .split(/\s+/)
      .map((t) => normaliseInvoiceNumber(t))
      .filter(Boolean);

    const matchesInv =
      (invClean.length > 0 && srcClean.includes(invClean)) ||
      (invNorm.length > 0 && srcTokensNorm.includes(invNorm));

    if (!matchesInv) {
      checks.push({
        id: "source_text_mismatch_invoice_number",
        severity: "warning",
        field: "invoice_number",
        message: `Model-reported source text for invoice number ("${rawSrc}") does not contain "${rawInv}". Verify against the document.`,
      });
    }
  }

  if (totalPence !== null && hasNonEmptyText(invoice.source_text?.total)) {
    const srcTotalText = invoice.source_text!.total!.trim();
    const numericMatches = srcTotalText.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
    if (numericMatches.length > 0) {
      const hasNegIndicator =
        srcTotalText.includes("-") || /\([^)]*\d[^)]*\)/.test(srcTotalText);
      const parsedPences = numericMatches
        .map((m) => toPence(Number(m.replace(/,/g, ""))))
        .filter((p): p is number => p !== null);

      const matchesTotal = parsedPences.some(
        (p) =>
          p === totalPence ||
          (totalPence < 0 && hasNegIndicator && p === Math.abs(totalPence)),
      );

      if (!matchesTotal) {
        checks.push({
          id: "source_text_mismatch_total",
          severity: "warning",
          field: "total",
          message: `Model-reported source text for total ("${srcTotalText}") does not match ${formatMoney(
            totalPence,
            currency,
          )}. Verify against the document.`,
        });
      }
    }
  }

  return {
    status: computeTriageStatus(checks),
    checks,
  };
}
