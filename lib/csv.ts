import { toPence } from "@/lib/money";
import type { ExtractedInvoice } from "@/lib/types";

export interface ApprovedExportRow {
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_pence: number | null;
  decided_by: string;
  decided_at: string;
  final_values: ExtractedInvoice;
}

const CSV_HEADERS = [
  "Vendor",
  "Invoice Number",
  "Invoice Date",
  "Due Date",
  "Net (Pounds)",
  "VAT (Pounds)",
  "Total (Pounds)",
  "PO Number",
  "Decided By",
  "Decided At",
];

function formatPoundsDecimalFromPence(pence: number | null | undefined): string {
  if (pence === null || pence === undefined || !Number.isInteger(pence)) {
    return "";
  }
  const neg = pence < 0;
  const abs = Math.abs(pence);
  const whole = Math.floor(abs / 100);
  const frac = (abs % 100).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/**
 * Sanitises text fields against spreadsheet formula injection (=, +, -, @, tab, CR)
 * by prefixing with a single quote, then RFC 4180 quotes when needed.
 */
export function escapeCsvText(raw: string | null | undefined): string {
  const str = raw ?? "";
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Formats validated numeric pound amounts strictly as plain numbers (no quote prefix).
 */
function escapeCsvNumeric(formattedNumber: string): string {
  return formattedNumber;
}

export function buildApprovedInvoicesCsv(
  rows: ReadonlyArray<ApprovedExportRow>,
): string {
  const lines: string[] = [CSV_HEADERS.map(escapeCsvText).join(",")];

  for (const row of rows) {
    const netPence = toPence(row.final_values?.subtotal);
    const vatPence = toPence(row.final_values?.tax_amount);
    const totalPence =
      row.total_pence !== null ? row.total_pence : toPence(row.final_values?.total);

    const cells = [
      escapeCsvText(row.vendor_name ?? row.final_values?.vendor_name ?? ""),
      escapeCsvText(row.invoice_number ?? row.final_values?.invoice_number ?? ""),
      escapeCsvText(row.invoice_date ?? row.final_values?.invoice_date ?? ""),
      escapeCsvText(row.final_values?.due_date ?? ""),
      escapeCsvNumeric(formatPoundsDecimalFromPence(netPence)),
      escapeCsvNumeric(formatPoundsDecimalFromPence(vatPence)),
      escapeCsvNumeric(formatPoundsDecimalFromPence(totalPence)),
      escapeCsvText(row.final_values?.po_number ?? ""),
      escapeCsvText(row.decided_by),
      escapeCsvText(row.decided_at),
    ];

    lines.push(cells.join(","));
  }

  return `${lines.join("\r\n")}\r\n`;
}
