import { describe, expect, it } from "vitest";
import { compareSecondOpinion } from "@/lib/second-opinion";
import type { ExtractedInvoice } from "@/lib/types";

function makeInv(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    is_invoice: true,
    document_type: "invoice",
    vendor_name: "Severn Valley Office Supplies Ltd",
    vendor_address: "22 Canal Wharf",
    invoice_number: "SV-0042",
    invoice_date: "2026-11-18",
    invoice_date_raw: "18 November 2026",
    due_date: "2026-12-18",
    due_date_raw: "18 December 2026",
    currency: "GBP",
    po_number: "PO-1",
    line_items: [],
    subtotal: 100,
    tax_amount: 20,
    tax_rate: 20,
    total: 120,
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

describe("compareSecondOpinion", () => {
  it("returns no checks when vendor, invoice number, and total agree (even with minor formatting differences)", () => {
    const a = makeInv();
    const b = makeInv({
      vendor_name: "SEVERN VALLEY OFFICE SUPPLIES LIMITED",
      invoice_number: "sv/42",
      total: 120.0,
    });
    expect(compareSecondOpinion(a, b)).toEqual([]);
  });

  it("returns AMBER warnings for each disagreed field among vendor, invoice_number, and total", () => {
    const a = makeInv();
    const b = makeInv({
      vendor_name: "Severn Logistics Ltd",
      invoice_number: "SV-0048",
      total: 128.0,
    });
    const checks = compareSecondOpinion(a, b);
    expect(checks).toHaveLength(3);
    expect(checks.every((c) => c.severity === "warning")).toBe(true);
    expect(checks.map((c) => c.field)).toEqual([
      "vendor_name",
      "invoice_number",
      "total",
    ]);
  });
});
