import type { ExtractedInvoice } from "@/lib/types";
import { toPence } from "@/lib/validate";

export interface FieldChange {
  field: string;
  label: string;
  originalValue: string | number | null;
  editedValue: string | number | null;
}

const STRING_FIELDS: ReadonlyArray<{
  key:
    | "vendor_name"
    | "vendor_address"
    | "invoice_number"
    | "invoice_date"
    | "due_date"
    | "currency"
    | "po_number";
  label: string;
}> = [
  { key: "vendor_name", label: "Vendor name" },
  { key: "vendor_address", label: "Vendor address" },
  { key: "invoice_number", label: "Invoice number" },
  { key: "invoice_date", label: "Invoice date" },
  { key: "due_date", label: "Due date" },
  { key: "currency", label: "Currency" },
  { key: "po_number", label: "PO number" },
];

const MONEY_FIELDS: ReadonlyArray<{
  key: "subtotal" | "tax_amount" | "total";
  label: string;
}> = [
  { key: "subtotal", label: "Subtotal" },
  { key: "tax_amount", label: "Tax amount" },
  { key: "total", label: "Total" },
];

function normalizeText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeNumber(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

/**
 * Pure comparison between the immutable original extraction and the clerk-edited
 * invoice. Returns the ordered list of changed fields.
 */
export function diffInvoice(
  original: ExtractedInvoice,
  edited: ExtractedInvoice,
): FieldChange[] {
  const changes: FieldChange[] = [];

  for (const { key, label } of STRING_FIELDS) {
    const orig = normalizeText(original[key]);
    const next = normalizeText(edited[key]);
    if (orig !== next) {
      changes.push({
        field: key,
        label,
        originalValue: orig,
        editedValue: next,
      });
    }
  }

  for (const { key, label } of MONEY_FIELDS) {
    const origPence = toPence(original[key]);
    const nextPence = toPence(edited[key]);
    if (origPence !== nextPence) {
      changes.push({
        field: key,
        label,
        originalValue: normalizeNumber(original[key]),
        editedValue: normalizeNumber(edited[key]),
      });
    }
  }

  const origRate = normalizeNumber(original.tax_rate);
  const nextRate = normalizeNumber(edited.tax_rate);
  if (origRate !== nextRate) {
    changes.push({
      field: "tax_rate",
      label: "Tax rate",
      originalValue: origRate,
      editedValue: nextRate,
    });
  }

  const origLines = Array.isArray(original.line_items) ? original.line_items : [];
  const nextLines = Array.isArray(edited.line_items) ? edited.line_items : [];
  const maxLen = Math.max(origLines.length, nextLines.length);

  for (let i = 0; i < maxLen; i += 1) {
    const lineNum = i + 1;
    const origItem = origLines[i];
    const nextItem = nextLines[i];

    if (!origItem && nextItem) {
      changes.push({
        field: `line_items[${i}]`,
        label: `Line ${lineNum} (added)`,
        originalValue: null,
        editedValue: normalizeText(nextItem.description) ?? "(new line item)",
      });
      continue;
    }

    if (origItem && !nextItem) {
      changes.push({
        field: `line_items[${i}]`,
        label: `Line ${lineNum} (removed)`,
        originalValue: normalizeText(origItem.description) ?? "(line item)",
        editedValue: null,
      });
      continue;
    }

    if (origItem && nextItem) {
      const origDesc = normalizeText(origItem.description);
      const nextDesc = normalizeText(nextItem.description);
      if (origDesc !== nextDesc) {
        changes.push({
          field: `line_items[${i}].description`,
          label: `Line ${lineNum} description`,
          originalValue: origDesc,
          editedValue: nextDesc,
        });
      }

      const origQty = normalizeNumber(origItem.quantity);
      const nextQty = normalizeNumber(nextItem.quantity);
      if (origQty !== nextQty) {
        changes.push({
          field: `line_items[${i}].quantity`,
          label: `Line ${lineNum} quantity`,
          originalValue: origQty,
          editedValue: nextQty,
        });
      }

      if (toPence(origItem.unit_price) !== toPence(nextItem.unit_price)) {
        changes.push({
          field: `line_items[${i}].unit_price`,
          label: `Line ${lineNum} unit price`,
          originalValue: normalizeNumber(origItem.unit_price),
          editedValue: normalizeNumber(nextItem.unit_price),
        });
      }

      if (toPence(origItem.line_total) !== toPence(nextItem.line_total)) {
        changes.push({
          field: `line_items[${i}].line_total`,
          label: `Line ${lineNum} total`,
          originalValue: normalizeNumber(origItem.line_total),
          editedValue: normalizeNumber(nextItem.line_total),
        });
      }
    }
  }

  return changes;
}

export function isFieldChanged(
  changes: ReadonlyArray<FieldChange>,
  field: string,
): boolean {
  return changes.some((c) => c.field === field);
}
