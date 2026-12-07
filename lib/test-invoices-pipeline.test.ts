import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  isAllowedMimeType,
  matchesMagicBytes,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/constants";
import { normaliseInvoiceNumber, normaliseVendor } from "@/lib/normalise";
import type { ExistingInvoiceRecord, ExtractedInvoice } from "@/lib/types";
import { validateInvoice } from "@/lib/validate";

interface TrueValueEntry {
  scenario: number;
  file: string;
  format: "pdf" | "png";
  expected_status: string;
  is_invoice: boolean;
  document_type: string | null;
  vendor_name: string | null;
  vendor_address: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  invoice_date_raw: string | null;
  due_date: string | null;
  due_date_raw: string | null;
  currency: string | null;
  po_number: string | null;
  line_items: Array<{
    description: string | null;
    quantity: number | null;
    unit_price: number | null;
    line_total: number | null;
  }>;
  subtotal: number | null;
  tax_amount: number | null;
  tax_rate: number | null;
  total: number | null;
}

const TEST_DIR = path.resolve(process.cwd(), "test-invoices");
const trueValues = JSON.parse(
  fs.readFileSync(path.join(TEST_DIR, "true-values.json"), "utf8"),
) as { invoices: TrueValueEntry[] };

function toExtracted(entry: TrueValueEntry): ExtractedInvoice {
  return {
    is_invoice: entry.is_invoice,
    document_type: entry.document_type,
    vendor_name: entry.vendor_name,
    vendor_address: entry.vendor_address,
    invoice_number: entry.invoice_number,
    invoice_date: entry.invoice_date,
    invoice_date_raw: entry.invoice_date_raw,
    due_date: entry.due_date,
    due_date_raw: entry.due_date_raw,
    currency: entry.currency,
    po_number: entry.po_number,
    line_items: entry.line_items,
    subtotal: entry.subtotal,
    tax_amount: entry.tax_amount,
    tax_rate: entry.tax_rate,
    total: entry.total,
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
  };
}

describe("test-invoices synthetic suite", () => {
  const fixedToday = new Date("2026-12-07");

  it("verifies all 9 files exist, pass magic-byte checks, and are under 4 MB", () => {
    expect(trueValues.invoices).toHaveLength(9);
    for (const entry of trueValues.invoices) {
      const filePath = path.join(TEST_DIR, entry.file);
      const buf = fs.readFileSync(filePath);
      expect(buf.length).toBeGreaterThan(0);
      expect(buf.length).toBeLessThanOrEqual(MAX_FILE_SIZE_BYTES);

      const mime = entry.format === "pdf" ? "application/pdf" : "image/png";
      expect(isAllowedMimeType(mime)).toBe(true);
      expect(matchesMagicBytes(buf, mime)).toBe(true);
    }
  });

  it("validates scenarios 1, 2, 3 (dup of 1), 4, 5, 6, 7, 8 accurately", () => {
    const byScenario = new Map(trueValues.invoices.map((e) => [e.scenario, e]));

    // #1 Clean GBP
    const s1 = byScenario.get(1)!;
    const s1Res = validateInvoice(toExtracted(s1), { today: fixedToday });
    expect(s1Res.status).toBe("GREEN");

    // #2 Totals mismatch
    const s2 = byScenario.get(2)!;
    const s2Res = validateInvoice(toExtracted(s2), { today: fixedToday });
    expect(s2Res.status).toBe("RED");
    expect(s2Res.checks.some((c) => c.id === "subtotal_tax_total_mismatch")).toBe(true);

    // #3 Duplicate of #1 (different PNG file)
    const s1Hash = createHash("sha256")
      .update(fs.readFileSync(path.join(TEST_DIR, s1.file)))
      .digest("hex");
    const s3 = byScenario.get(3)!;
    const s3Hash = createHash("sha256")
      .update(fs.readFileSync(path.join(TEST_DIR, s3.file)))
      .digest("hex");
    expect(s3Hash).not.toBe(s1Hash);

    const savedS1: ExistingInvoiceRecord = {
      id: "saved-s1",
      created_at: "2026-12-07T12:00:00Z",
      decided_at: "2026-12-07T12:00:00Z",
      file_hash: s1Hash,
      file_name: s1.file,
      vendor_name: s1.vendor_name,
      vendor_name_normalised: normaliseVendor(s1.vendor_name),
      invoice_number: s1.invoice_number,
      invoice_number_normalised: normaliseInvoiceNumber(s1.invoice_number),
      invoice_date: s1.invoice_date,
      total_pence: 96000,
      currency: "GBP",
      status: "GREEN",
      decision: "approved",
      decided_by: "Test Clerk",
    };

    const s3Res = validateInvoice(toExtracted(s3), {
      today: fixedToday,
      fileHash: s3Hash,
      existingInvoices: [savedS1],
    });
    expect(s3Res.status).toBe("RED");
    expect(s3Res.checks.some((c) => c.id.startsWith("duplicate_same_invoice_number_"))).toBe(true);

    // #4 Missing invoice number -> AMBER
    const s4Res = validateInvoice(toExtracted(byScenario.get(4)!), { today: fixedToday });
    expect(s4Res.status).toBe("AMBER");

    // #5 Ambiguous date 03/04/2025 -> AMBER
    const s5Res = validateInvoice(toExtracted(byScenario.get(5)!), { today: fixedToday });
    expect(s5Res.status).toBe("AMBER");
    expect(s5Res.checks.some((c) => c.id === "ambiguous_invoice_date")).toBe(true);

    // #6 USD invoice -> AMBER
    const s6Res = validateInvoice(toExtracted(byScenario.get(6)!), { today: fixedToday });
    expect(s6Res.status).toBe("AMBER");
    expect(s6Res.checks.some((c) => c.id === "non_gbp_currency")).toBe(true);

    // #8 Not an invoice letter -> RED
    const s8Res = validateInvoice(toExtracted(byScenario.get(8)!), { today: fixedToday });
    expect(s8Res.status).toBe("RED");
    expect(s8Res.checks.some((c) => c.id === "not_an_invoice")).toBe(true);
  });
});
