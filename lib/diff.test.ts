import { describe, expect, it } from "vitest";
import { diffInvoice, isFieldChanged } from "@/lib/diff";
import type { ExtractedInvoice } from "@/lib/types";

function makeInvoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    is_invoice: true,
    document_type: "invoice",
    vendor_name: "Thames Office Supplies Ltd",
    vendor_address: "14 Millbank, London",
    invoice_number: "INV-100",
    invoice_date: "2025-06-01",
    invoice_date_raw: "01/06/2025",
    due_date: "2025-07-01",
    due_date_raw: "01/07/2025",
    currency: "GBP",
    po_number: "PO-42",
    line_items: [
      { description: "Paper", quantity: 2, unit_price: 25, line_total: 50 },
    ],
    subtotal: 50,
    tax_amount: 10,
    tax_rate: 20,
    total: 60,
    confidence: {
      vendor_name: "high",
      vendor_address: "high",
      invoice_number: "high",
      invoice_date: "high",
      due_date: "high",
      currency: "high",
      po_number: "high",
      line_items: "high",
      subtotal: "high",
      tax_amount: "high",
      tax_rate: "high",
      total: "high",
    },
    notes: {
      vendor_name: null,
      vendor_address: null,
      invoice_number: null,
      invoice_date: null,
      due_date: null,
      currency: null,
      po_number: null,
      line_items: null,
      subtotal: null,
      tax_amount: null,
      tax_rate: null,
      total: null,
      general: null,
    },
    ...overrides,
  };
}

describe("diffInvoice", () => {
  it("returns empty array when original and edited are identical", () => {
    const orig = makeInvoice();
    const edited = structuredClone(orig);
    expect(diffInvoice(orig, edited)).toEqual([]);
  });

  it("ignores whitespace-only differences or null vs empty string", () => {
    const orig = makeInvoice({ po_number: null, vendor_name: "Acme Ltd" });
    const edited = makeInvoice({ po_number: "   ", vendor_name: "  Acme Ltd  " });
    expect(diffInvoice(orig, edited)).toEqual([]);
  });

  it("detects edited scalar string and money fields accurately", () => {
    const orig = makeInvoice();
    const edited = makeInvoice({
      vendor_name: "Thames Office Ltd",
      total: 72.0,
    });
    const changes = diffInvoice(orig, edited);
    expect(changes).toHaveLength(2);
    expect(isFieldChanged(changes, "vendor_name")).toBe(true);
    expect(isFieldChanged(changes, "total")).toBe(true);
    expect(isFieldChanged(changes, "invoice_number")).toBe(false);
    expect(changes[0]).toEqual({
      field: "vendor_name",
      label: "Vendor name",
      originalValue: "Thames Office Supplies Ltd",
      editedValue: "Thames Office Ltd",
    });
  });

  it("detects line item cell edits, additions, and removals", () => {
    const orig = makeInvoice({
      line_items: [
        { description: "Paper", quantity: 2, unit_price: 25, line_total: 50 },
        { description: "Pens", quantity: 1, unit_price: 10, line_total: 10 },
      ],
    });
    const edited = makeInvoice({
      line_items: [
        { description: "Paper A4", quantity: 2, unit_price: 25, line_total: 50 },
      ],
    });
    const changes = diffInvoice(orig, edited);
    expect(changes).toEqual([
      {
        field: "line_items[0].description",
        label: "Line 1 description",
        originalValue: "Paper",
        editedValue: "Paper A4",
      },
      {
        field: "line_items[1]",
        label: "Line 2 (removed)",
        originalValue: "Pens",
        editedValue: null,
      },
    ]);
  });

  it("detects newly added line items", () => {
    const orig = makeInvoice();
    const edited = makeInvoice({
      line_items: [
        ...orig.line_items,
        { description: "Delivery", quantity: 1, unit_price: 12, line_total: 12 },
      ],
    });
    const changes = diffInvoice(orig, edited);
    expect(changes).toEqual([
      {
        field: "line_items[1]",
        label: "Line 2 (added)",
        originalValue: null,
        editedValue: "Delivery",
      },
    ]);
  });
});
