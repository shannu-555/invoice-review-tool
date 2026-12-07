import { describe, expect, it } from "vitest";
import { buildApprovedInvoicesCsv } from "@/lib/csv";
import type { ExtractedInvoice } from "@/lib/types";

function makeFinalValues(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    is_invoice: true,
    document_type: "invoice",
    vendor_name: "Acme, Ltd.",
    vendor_address: null,
    invoice_number: "INV-1",
    invoice_date: "2026-11-18",
    invoice_date_raw: null,
    due_date: "2026-12-18",
    due_date_raw: null,
    currency: "GBP",
    po_number: "PO-99",
    line_items: [],
    subtotal: 800,
    tax_amount: 160,
    tax_rate: 20,
    total: 960,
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

describe("buildApprovedInvoicesCsv", () => {
  it("formats approved invoices in pounds with proper CSV escaping", () => {
    const csv = buildApprovedInvoicesCsv([
      {
        vendor_name: "Acme, Ltd.",
        invoice_number: "INV-1",
        invoice_date: "2026-11-18",
        total_pence: 96000,
        decided_by: "Sarah Patel",
        decided_at: "2026-12-07T10:00:00.000Z",
        final_values: makeFinalValues(),
      },
    ]);

    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "Vendor,Invoice Number,Invoice Date,Due Date,Net (Pounds),VAT (Pounds),Total (Pounds),PO Number,Decided By,Decided At",
    );
    expect(lines[1]).toBe(
      '"Acme, Ltd.",INV-1,2026-11-18,2026-12-18,800.00,160.00,960.00,PO-99,Sarah Patel,2026-12-07T10:00:00.000Z',
    );
  });

  it("neutralizes spreadsheet formula injection on text fields (= + - @ tab CR) while keeping amounts numeric", () => {
    const csv = buildApprovedInvoicesCsv([
      {
        vendor_name: "=CMD()",
        invoice_number: "+SUM(1,2)",
        invoice_date: "2026-11-28",
        total_pence: -18000,
        decided_by: "@admin",
        decided_at: "2026-12-07T10:00:00.000Z",
        final_values: makeFinalValues({
          subtotal: -150,
          tax_amount: -30,
          total: -180,
          po_number: "-100",
        }),
      },
      {
        vendor_name: "\t=HYPERLINK(\"http://bad\")",
        invoice_number: "\r-2+3",
        invoice_date: "2026-11-29",
        total_pence: 12000,
        decided_by: "Sarah",
        decided_at: "2026-12-07T11:00:00.000Z",
        final_values: makeFinalValues({
          subtotal: 100,
          tax_amount: 20,
          total: 120,
          po_number: "PO-1",
        }),
      },
    ]);
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'+SUM(1,2)");
    expect(csv).toContain("'@admin");
    expect(csv).toContain("'-100");
    expect(csv).toContain("'\t=HYPERLINK");
    expect(csv).toContain("\"'\r-2+3\"");
    expect(csv).toContain("-150.00,-30.00,-180.00");
    expect(csv).toContain("100.00,20.00,120.00");
  });
});
