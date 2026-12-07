import { describe, expect, it } from "vitest";
import type { ExtractedInvoice } from "@/lib/types";
import {
  formatMoney,
  multiplyQuantityByPence,
  toPence,
  validateInvoice,
} from "@/lib/validate";

const FIXED_TODAY = new Date("2025-06-15");

function makeCleanInvoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    is_invoice: true,
    document_type: "invoice",
    vendor_name: "Thames Office Supplies Ltd",
    vendor_address: "14 Millbank, London SW1P 4QE",
    invoice_number: "INV-2025-0412",
    invoice_date: "2025-06-01",
    invoice_date_raw: "01 June 2025",
    due_date: "2025-07-01",
    due_date_raw: "01 July 2025",
    currency: "GBP",
    po_number: "PO-88310",
    line_items: [
      {
        description: "A4 Recycled Paper (Boxes)",
        quantity: 10,
        unit_price: 25.0,
        line_total: 250.0,
      },
      {
        description: "Printer Toner Cartridges",
        quantity: 2,
        unit_price: 125.0,
        line_total: 250.0,
      },
    ],
    subtotal: 500.0,
    tax_amount: 100.0,
    tax_rate: 20,
    total: 600.0,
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

describe("money helpers (integer pence)", () => {
  it("converts floats like 0.1 + 0.2 and 19.99 to exact pence", () => {
    expect(toPence(0.1)).toBe(10);
    expect(toPence(0.2)).toBe(20);
    expect(toPence(0.1 + 0.2)).toBe(30);
    expect(toPence(19.99)).toBe(1999);
    expect(toPence(1.005)).toBe(101);
    expect(toPence(-12.34)).toBe(-1234);
    expect(toPence(null)).toBeNull();
  });

  it("multiplies fractional quantities without floating-point drift", () => {
    expect(multiplyQuantityByPence(0.1 + 0.2, 1000)).toBe(300);
    expect(multiplyQuantityByPence(3, 1999)).toBe(5997);
    expect(multiplyQuantityByPence(0.5, 101)).toBe(51);
  });

  it("formats integer pence into plain-English currency strings", () => {
    expect(formatMoney(118000, "GBP")).toBe("£1,180.00");
    expect(formatMoney(110800, "GBP")).toBe("£1,108.00");
    expect(formatMoney(-455, "USD")).toBe("-$4.55");
  });
});

describe("validateInvoice", () => {
  it("1. passes a clean 20% VAT invoice as GREEN", () => {
    const result = validateInvoice(makeCleanInvoice(), {
      today: FIXED_TODAY,
      existingInvoices: [],
    });
    expect(result.status).toBe("GREEN");
    expect(result.checks).toEqual([]);
  });

  it("2. passes a clean 0% VAT invoice as GREEN", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        tax_amount: 0,
        tax_rate: 0,
        total: 500.0,
      }),
      { today: FIXED_TODAY, existingInvoices: [] },
    );
    expect(result.status).toBe("GREEN");
    expect(result.checks).toEqual([]);
  });

  it("3. passes a clean 5% reduced-rate VAT invoice as GREEN", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        tax_amount: 25.0,
        tax_rate: 5,
        total: 525.0,
      }),
      { today: FIXED_TODAY, existingInvoices: [] },
    );
    expect(result.status).toBe("GREEN");
    expect(result.checks).toEqual([]);
  });

  it("4. treats non-ambiguous UK raw dates (25/04/2025) and equal parts (04/04/2025) as GREEN", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2025-04-25",
        invoice_date_raw: "25/04/2025",
        due_date: "2025-05-25",
        due_date_raw: "04/04/2025",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
    expect(result.checks).toEqual([]);
  });

  it("5. flags missing vendor_name (null or whitespace) as AMBER warning", () => {
    const result = validateInvoice(
      makeCleanInvoice({ vendor_name: "   " }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "missing_required_vendor_name",
        severity: "warning",
        field: "vendor_name",
      }),
    );
  });

  it("6. flags missing invoice_number as AMBER warning", () => {
    const result = validateInvoice(
      makeCleanInvoice({ invoice_number: null }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks.some((c) => c.field === "invoice_number" && c.severity === "warning")).toBe(
      true,
    );
  });

  it("7. flags missing invoice_date as AMBER warning", () => {
    const result = validateInvoice(
      makeCleanInvoice({ invoice_date: null, invoice_date_raw: null }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks.some((c) => c.field === "invoice_date" && c.severity === "warning")).toBe(
      true,
    );
  });

  it("8. flags missing total and currency as AMBER warnings", () => {
    const result = validateInvoice(
      makeCleanInvoice({ total: null, currency: null }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks.some((c) => c.field === "total" && c.severity === "warning")).toBe(true);
    expect(result.checks.some((c) => c.field === "currency" && c.severity === "warning")).toBe(true);
  });

  it("9. passes line items sum vs subtotal at 1p tolerance", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          { description: "Service A", quantity: 1, unit_price: 250.0, line_total: 250.0 },
          { description: "Service B", quantity: 1, unit_price: 250.01, line_total: 250.01 },
        ],
        subtotal: 500.0,
        tax_amount: 100.0,
        total: 600.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
  });

  it("10. fails line items sum vs subtotal at 2p difference with actual numbers", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          { description: "Service A", quantity: 1, unit_price: 250.0, line_total: 250.0 },
          { description: "Service B", quantity: 1, unit_price: 250.02, line_total: 250.02 },
        ],
        subtotal: 500.0,
        tax_amount: 100.0,
        total: 600.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    const check = result.checks.find((c) => c.id === "line_items_subtotal_mismatch");
    expect(check).toBeDefined();
    expect(check?.message).toContain("£500.02");
    expect(check?.message).toContain("£500.00");
  });

  it("11. compares line items to total when subtotal and tax are null (plain-English message)", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          { description: "Consultancy", quantity: 1, unit_price: 1180.0, line_total: 1180.0 },
        ],
        subtotal: null,
        tax_amount: null,
        tax_rate: null,
        total: 1108.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "line_items_total_mismatch",
        severity: "error",
        field: "total",
        message: expect.stringContaining("Line items total £1,180.00 but invoice total says £1,108.00."),
      }),
    );
    const mismatch = result.checks.find((c) => c.id === "line_items_total_mismatch");
    expect(mismatch?.message).toMatch(/discounts, shipping, or deposits/i);
  });

  it("12. passes subtotal + tax_amount = total at 1p tolerance", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        subtotal: 500.0,
        tax_amount: 100.0,
        total: 600.01,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
  });

  it("13. fails subtotal + tax_amount = total at 2p difference", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        subtotal: 500.0,
        tax_amount: 100.0,
        total: 600.02,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    const check = result.checks.find((c) => c.id === "subtotal_tax_total_mismatch");
    expect(check).toBeDefined();
    expect(check?.message).toContain("£600.00");
    expect(check?.message).toContain("£600.02");
  });

  it("14. flags when subtotal and total differ but tax_amount is null", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        subtotal: 500.0,
        tax_amount: null,
        total: 600.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    expect(result.checks.some((c) => c.id === "subtotal_total_mismatch_missing_tax")).toBe(true);
  });

  it("15. passes quantity * unit_price = line_total at 1p rounding tolerance", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          {
            description: "Split pack",
            quantity: 3,
            unit_price: 33.33,
            line_total: 100.0,
          },
        ],
        subtotal: 100.0,
        tax_amount: 20.0,
        total: 120.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
  });

  it("16. fails quantity * unit_price = line_total at 2p difference", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          {
            description: "Split pack",
            quantity: 3,
            unit_price: 33.33,
            line_total: 100.01,
          },
        ],
        subtotal: 100.01,
        tax_amount: 20.0,
        total: 120.01,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    const check = result.checks.find((c) => c.id === "line_item_math_1");
    expect(check).toBeDefined();
    expect(check?.field).toBe("line_items[0]");
    expect(check?.message).toContain("£99.99");
    expect(check?.message).toContain("£100.01");
  });

  it("17. avoids classic floating-point traps such as 0.1 + 0.2 and 19.99 * 3", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          { description: "Item A", quantity: 1, unit_price: 0.1, line_total: 0.1 },
          { description: "Item B", quantity: 1, unit_price: 0.2, line_total: 0.2 },
          { description: "Item C", quantity: 3, unit_price: 19.99, line_total: 59.97 },
          { description: "Item D", quantity: 0.1 + 0.2, unit_price: 10.0, line_total: 3.0 },
        ],
        subtotal: 63.27,
        tax_amount: 0,
        tax_rate: 0,
        total: 63.27,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
    expect(result.checks).toEqual([]);
  });

  it("18. flags invalid calendar invoice_date (e.g. 2025-02-30) as RED", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2025-02-30",
        invoice_date_raw: "30/02/2025",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    expect(result.checks.some((c) => c.id === "invalid_invoice_date")).toBe(true);
  });

  it("19. flags future invoice_date as RED", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2025-06-16",
        invoice_date_raw: "16 June 2025",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    expect(result.checks.some((c) => c.id === "future_invoice_date")).toBe(true);
  });

  it("20. warns when invoice_date is older than 12 months (AMBER)", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2024-06-14",
        invoice_date_raw: "14 June 2024",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "stale_invoice_date",
        severity: "warning",
        field: "invoice_date",
      }),
    );
  });

  it("21. passes invoice_date that is exactly 12 months old as GREEN", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2024-06-15",
        invoice_date_raw: "15 June 2024",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
  });

  it("22. flags due_date before invoice_date as RED", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2025-06-10",
        due_date: "2025-06-05",
        due_date_raw: "05 June 2025",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    expect(result.checks.some((c) => c.id === "due_date_before_invoice_date")).toBe(true);
  });

  it("23. warns when due_date equals invoice_date instead of being after it", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2025-06-01",
        due_date: "2025-06-01",
        due_date_raw: "01 June 2025",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks.some((c) => c.id === "due_date_not_after_invoice_date")).toBe(true);
  });

  it("24. warns on ambiguous numeric dates (03/04/2025) assuming UK DD/MM", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_date: "2025-04-03",
        invoice_date_raw: "03/04/2025",
        due_date: "2025-05-03",
        due_date_raw: "03/05/2025",
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    const invWarn = result.checks.find((c) => c.id === "ambiguous_invoice_date");
    const dueWarn = result.checks.find((c) => c.id === "ambiguous_due_date");
    expect(invWarn?.message).toContain("UK DD/MM");
    expect(invWarn?.message).toContain("2025-04-03");
    expect(dueWarn?.message).toContain("UK DD/MM");
    expect(dueWarn?.message).toContain("2025-05-03");
  });

  it("25. produces warning with model note for low-confidence fields", () => {
    const base = makeCleanInvoice();
    const result = validateInvoice(
      makeCleanInvoice({
        confidence: { ...base.confidence, po_number: "low" },
        notes: { ...base.notes, po_number: "Smudged stamp near top right corner." },
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks).toContainEqual({
      id: "low_confidence_po_number",
      severity: "warning",
      field: "po_number",
      message: "Low confidence on PO number: Smudged stamp near top right corner.",
    });
  });

  it("26. flags is_invoice === false as RED error", () => {
    const base = makeCleanInvoice();
    const result = validateInvoice(
      makeCleanInvoice({
        is_invoice: false,
        document_type: "quote",
        notes: { ...base.notes, general: "Header says Quotation only." },
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    const check = result.checks.find((c) => c.id === "not_an_invoice");
    expect(check?.severity).toBe("error");
    expect(check?.message).toContain("quote");
  });

  it("27. warns when effective tax rate is not ~0%, 5%, or 20%", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        subtotal: 500.0,
        tax_amount: 75.0,
        tax_rate: 15,
        total: 575.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    const check = result.checks.find((c) => c.id === "unexpected_tax_rate");
    expect(check).toBeDefined();
    expect(check?.message).toContain("15.0%");
  });

  it("28. handles optional null fields cleanly without false failures", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        vendor_address: null,
        due_date: null,
        due_date_raw: null,
        po_number: null,
        line_items: [],
        subtotal: null,
        tax_amount: null,
        tax_rate: null,
        total: 250.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
    expect(result.checks).toEqual([]);
  });

  it("29. elevates overall status to RED when both errors and warnings are present", () => {
    const base = makeCleanInvoice();
    const result = validateInvoice(
      makeCleanInvoice({
        is_invoice: false,
        confidence: { ...base.confidence, vendor_name: "low" },
        notes: { ...base.notes, vendor_name: "Partially cropped." },
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    expect(result.checks.some((c) => c.severity === "error")).toBe(true);
    expect(result.checks.some((c) => c.severity === "warning")).toBe(true);
  });

  it("30. warns when currency is not GBP (AMBER)", () => {
    const result = validateInvoice(
      makeCleanInvoice({ currency: "USD" }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "non_gbp_currency",
        severity: "warning",
        field: "currency",
      }),
    );
  });

  it("31. warns when total or amounts are negative as a possible credit note", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        line_items: [
          { description: "Returned goods", quantity: 1, unit_price: -100.0, line_total: -100.0 },
        ],
        subtotal: -100.0,
        tax_amount: -20.0,
        total: -120.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    const creditChecks = result.checks.filter((c) =>
      c.message.includes("This looks like a credit note"),
    );
    expect(creditChecks.length).toBeGreaterThanOrEqual(3);
    expect(creditChecks.some((c) => c.field === "total")).toBe(true);
    expect(creditChecks.some((c) => c.field === "subtotal")).toBe(true);
    expect(creditChecks.some((c) => c.field === "line_items[0]")).toBe(true);
  });

  it("32. mentions discounts, shipping, or deposits on subtotal + tax vs total mismatch", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        subtotal: 500.0,
        tax_amount: 100.0,
        total: 550.0,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("RED");
    const check = result.checks.find((c) => c.id === "subtotal_tax_total_mismatch");
    expect(check?.message).toMatch(/discounts, shipping, or deposits/i);
  });

  it("33. warns (AMBER) when duplicateCheckSkipped is true instead of a silent GREEN pass", () => {
    const result = validateInvoice(makeCleanInvoice(), {
      today: FIXED_TODAY,
      duplicateCheckSkipped: true,
    });
    expect(result.status).toBe("AMBER");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "duplicate_check_skipped",
        severity: "warning",
      }),
    );
  });

  it("34. flags RED when existingInvoices in context has a matching duplicate", () => {
    const result = validateInvoice(makeCleanInvoice(), {
      today: FIXED_TODAY,
      fileHash: "hash-abc",
      existingInvoices: [
        {
          id: "rec-1",
          created_at: "2025-06-05T10:00:00Z",
          decided_at: "2025-06-05T10:05:00Z",
          file_hash: "hash-abc",
          file_name: "inv.pdf",
          vendor_name: "Thames Office Supplies Ltd",
          vendor_name_normalised: "thames office supplies",
          invoice_number: "INV-2025-0412",
          invoice_number_normalised: "INV2025412",
          invoice_date: "2025-06-01",
          total_pence: 60000,
          currency: "GBP",
          status: "GREEN",
          decision: "approved",
          decided_by: "Alice Smith",
        },
      ],
    });
    expect(result.status).toBe("RED");
    expect(result.checks.some((c) => c.id === "duplicate_exact_file_rec-1")).toBe(true);
  });

  it("35. warns AMBER when model-reported source_text does not match extracted total or invoice number", () => {
    const base = makeCleanInvoice();
    const result = validateInvoice(
      makeCleanInvoice({
        source_text: {
          vendor_name: "Thames Office Supplies Ltd",
          vendor_address: null,
          invoice_number: "Invoice #: INV-2025-9999",
          invoice_date: null,
          due_date: null,
          currency: null,
          po_number: null,
          line_items: null,
          subtotal: null,
          tax_amount: null,
          tax_rate: null,
          total: "TOTAL DUE: £750.00",
        },
        confidence: base.confidence,
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("AMBER");
    expect(
      result.checks.some((c) => c.id === "source_text_mismatch_invoice_number"),
    ).toBe(true);
    expect(
      result.checks.some((c) => c.id === "source_text_mismatch_total"),
    ).toBe(true);
  });

  it("36. passes GREEN when model-reported source_text matches extracted total and invoice number", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        source_text: {
          vendor_name: "Thames Office Supplies Ltd",
          vendor_address: null,
          invoice_number: "Invoice Number: INV-2025-0412",
          invoice_date: null,
          due_date: null,
          currency: null,
          po_number: null,
          line_items: null,
          subtotal: null,
          tax_amount: null,
          tax_rate: null,
          total: "TOTAL DUE: £600.00",
        },
      }),
      { today: FIXED_TODAY },
    );
    expect(result.status).toBe("GREEN");
  });

  it("37. avoids false AMBER on accounting parentheses negative source_text and leading-zero invoice_number", () => {
    const result = validateInvoice(
      makeCleanInvoice({
        invoice_number: "INV-0042",
        line_items: [
          { description: "Return", quantity: 1, unit_price: -150, line_total: -150 },
        ],
        subtotal: -150,
        tax_amount: -30,
        total: -180,
        source_text: {
          vendor_name: "Thames Office Supplies Ltd",
          vendor_address: null,
          invoice_number: "Invoice: INV-42",
          invoice_date: null,
          due_date: null,
          currency: null,
          po_number: null,
          line_items: null,
          subtotal: null,
          tax_amount: null,
          tax_rate: null,
          total: "TOTAL CREDIT: (£180.00)",
        },
      }),
      { today: FIXED_TODAY },
    );
    expect(
      result.checks.some((c) => c.id === "source_text_mismatch_invoice_number"),
    ).toBe(false);
    expect(
      result.checks.some((c) => c.id === "source_text_mismatch_total"),
    ).toBe(false);
  });
});
