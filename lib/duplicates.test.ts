import { describe, expect, it } from "vitest";
import { detectDuplicates } from "@/lib/duplicates";
import type { ExistingInvoiceRecord, ExtractedInvoice } from "@/lib/types";

function makeInvoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    is_invoice: true,
    document_type: "invoice",
    vendor_name: "Thames Office Supplies Ltd",
    vendor_address: "14 Millbank, London",
    invoice_number: "INV-0042",
    invoice_date: "2025-06-01",
    invoice_date_raw: "01 June 2025",
    due_date: "2025-07-01",
    due_date_raw: "01 July 2025",
    currency: "GBP",
    po_number: "PO-88310",
    line_items: [{ description: "Paper", quantity: 10, unit_price: 50, line_total: 500 }],
    subtotal: 500,
    tax_amount: 100,
    tax_rate: 20,
    total: 600,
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

function makePrevious(overrides: Partial<ExistingInvoiceRecord> = {}): ExistingInvoiceRecord {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    created_at: "2025-06-02T09:00:00Z",
    decided_at: "2025-06-02T09:15:00Z",
    file_hash: "original-file-hash",
    file_name: "thames-inv42.pdf",
    vendor_name: "Thames Office Supplies Limited",
    vendor_name_normalised: "thames office supplies",
    invoice_number: "INV/42",
    invoice_number_normalised: "INV42",
    invoice_date: "2025-06-01",
    total_pence: 60000,
    currency: "GBP",
    status: "GREEN",
    decision: "approved",
    decided_by: "Jane Doe",
    ...overrides,
  };
}

describe("detectDuplicates", () => {
  it("returns empty array when no earlier invoices match", () => {
    const checks = detectDuplicates(
      { invoice: makeInvoice(), fileHash: "new-hash" },
      [
        makePrevious({
          file_hash: "other-hash",
          vendor_name_normalised: "completely different",
          invoice_number_normalised: "OTHER99",
        }),
      ],
    );
    expect(checks).toEqual([]);
  });

  it("Rule A (RED): flags exact file hash match with date, decision, and clerk", () => {
    const checks = detectDuplicates(
      {
        invoice: makeInvoice({
          vendor_name: "Different Name",
          invoice_number: "DIFF-1",
        }),
        fileHash: "original-file-hash",
      },
      [makePrevious()],
    );
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({
      id: "duplicate_exact_file_11111111-1111-1111-1111-111111111111",
      severity: "error",
    });
    expect(checks[0].message).toContain("Exact file duplicate");
    expect(checks[0].message).toContain("2025-06-02");
    expect(checks[0].message).toContain("approved by Jane Doe");
  });

  it("Rule B (RED): flags same normalised vendor + same normalised invoice number", () => {
    const checks = detectDuplicates(
      {
        invoice: makeInvoice({
          vendor_name: "THAMES OFFICE SUPPLIES LTD.",
          invoice_number: "inv 0042",
        }),
        fileHash: "re-scanned-different-hash",
      },
      [makePrevious()],
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].severity).toBe("error");
    expect(checks[0].message).toContain("Same invoice number duplicate");
    expect(checks[0].message).toContain("2025-06-02");
    expect(checks[0].message).toContain("Jane Doe");
  });

  it("Rule C (AMBER): flags same normalised vendor + total + date with different invoice number", () => {
    const checks = detectDuplicates(
      {
        invoice: makeInvoice({
          invoice_number: "INV-0099",
        }),
        fileHash: "different-hash",
      },
      [makePrevious()],
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].severity).toBe("warning");
    expect(checks[0].message).toContain("Possible duplicate");
    expect(checks[0].message).toContain("£600.00");
    expect(checks[0].message).toContain("2025-06-01");
    expect(checks[0].message).toContain("Jane Doe");
  });

  it("includes previously rejected invoices and states 'previously rejected' in the message", () => {
    const checks = detectDuplicates(
      {
        invoice: makeInvoice(),
        fileHash: "different-hash",
      },
      [
        makePrevious({
          decision: "rejected",
          decided_by: "Mark Evans",
        }),
      ],
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].severity).toBe("error");
    expect(checks[0].message).toContain("previously rejected");
    expect(checks[0].message).toContain("Mark Evans");
  });

  it("does not trigger Rule C if total or date differs", () => {
    const checks = detectDuplicates(
      {
        invoice: makeInvoice({ invoice_number: "INV-0099", total: 600.01 }),
        fileHash: "different-hash",
      },
      [makePrevious()],
    );
    expect(checks).toEqual([]);
  });

  it("does not match same invoice number from two different vendors, nor INV-100 vs INV-1000", () => {
    const differentVendorChecks = detectDuplicates(
      {
        invoice: makeInvoice({
          vendor_name: "Pennine Facilities Maintenance Ltd",
          invoice_number: "INV/42",
        }),
        fileHash: "different-hash",
      },
      [makePrevious()],
    );
    expect(differentVendorChecks).toEqual([]);

    const differentNumberChecks = detectDuplicates(
      {
        invoice: makeInvoice({
          vendor_name: "Thames Office Supplies Ltd",
          invoice_number: "INV-1000",
          total: 750,
        }),
        fileHash: "different-hash",
      },
      [
        makePrevious({
          invoice_number: "INV-100",
          invoice_number_normalised: "INV100",
        }),
      ],
    );
    expect(differentNumberChecks).toEqual([]);
  });
});
