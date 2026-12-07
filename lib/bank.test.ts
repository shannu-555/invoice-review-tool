import { createHash } from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BankHashPepperMissingError,
  canOverrideBankChangeOnly,
  detectBankDetailChange,
  redactBankDetailsForStorage,
  sha256HexSync,
  summariseBankDetails,
  validateBankOverrideInput,
} from "@/lib/bank";
import { buildInvoiceInsertPayload } from "@/lib/db";
import type { ExistingInvoiceRecord, ExtractedInvoice } from "@/lib/types";
import { validateInvoice } from "@/lib/validate";

function makeInvoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    is_invoice: true,
    document_type: "invoice",
    vendor_name: "Severn Valley Office Supplies Ltd",
    vendor_address: "22 Canal Wharf, Birmingham",
    invoice_number: "SV-2026-0999",
    invoice_date: "2026-11-20",
    invoice_date_raw: "20 November 2026",
    due_date: "2026-12-20",
    due_date_raw: "20 December 2026",
    currency: "GBP",
    po_number: "PO-44910",
    bank_sort_code: "20-45-67",
    bank_account_number: "12345678",
    line_items: [{ description: "Paper", quantity: 1, unit_price: 100, line_total: 100 }],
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

describe("bank details hashing, redaction, and change alert", () => {
  const originalPepper = process.env.BANK_HASH_PEPPER;

  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalPepper === undefined) {
      delete process.env.BANK_HASH_PEPPER;
    } else {
      process.env.BANK_HASH_PEPPER = originalPepper;
    }
  });

  it("computes standard NIST SHA-256 hex synchronously", () => {
    const expected = createHash("sha256").update("council-bank-v1:204567:12345678").digest("hex");
    expect(sha256HexSync("council-bank-v1:204567:12345678")).toBe(expected);
  });

  it("uses BANK_HASH_PEPPER env var when hashing bank details", () => {
    process.env.BANK_HASH_PEPPER = "pepper-alpha-secret";
    const h1 = summariseBankDetails("20-45-67", "12345678");
    process.env.BANK_HASH_PEPPER = "pepper-beta-secret";
    const h2 = summariseBankDetails("20-45-67", "12345678");
    expect(h1.bankDetailsHash).toBeTruthy();
    expect(h2.bankDetailsHash).toBeTruthy();
    expect(h1.bankDetailsHash).not.toBe(h2.bankDetailsHash);
    expect(h1.bankAccountLast4).toBe("5678");
  });

  it("never includes raw sort code or account number anywhere in the DB insert payload", () => {
    process.env.BANK_HASH_PEPPER = "test-pepper-32chars-minimum-123456";
    const rawSort = "20-45-67";
    const rawAccount = "99887766";
    const inv = makeInvoice({
      bank_sort_code: rawSort,
      bank_account_number: rawAccount,
      notes: {
        ...makeInvoice().notes,
        general: "Printed bank: 20-45-67 acct 99887766",
      },
      source_text: {
        vendor_name: "Severn Valley",
        vendor_address: "22 Canal Wharf, 20-45-67",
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
        bank_sort_code: "Sort Code: 20-45-67",
        bank_account_number: "Acct: 99887766",
      },
    });

    const { bankDetailsHash, bankAccountLast4 } = summariseBankDetails(
      rawSort,
      rawAccount,
    );
    const dbPayload = buildInvoiceInsertPayload({
      file_hash: "file-hash-123",
      file_name: "inv.pdf",
      vendor_name: inv.vendor_name,
      vendor_name_normalised: "severn valley office supplies",
      invoice_number: inv.invoice_number,
      invoice_number_normalised: "SV2026999",
      invoice_date: inv.invoice_date,
      total_pence: 12000,
      currency: "GBP",
      status: "GREEN",
      decision: "approved",
      decision_reason: "All checks passed",
      decided_by: "Sarah Patel",
      bank_details_hash: bankDetailsHash,
      bank_account_last4: bankAccountLast4,
      original_extraction: inv,
      final_values: inv,
      edited_fields: [],
      checks: [],
    });

    const serialized = JSON.stringify(dbPayload);
    expect(serialized).not.toContain("99887766");
    expect(serialized).not.toContain("20-45-67");
    expect(serialized).not.toContain("204567");
    expect(dbPayload.bank_account_last4).toBe("7766");
    expect(dbPayload.bank_details_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("summarises sort code + account number to hash + last 4 digits only", () => {
    const a = summariseBankDetails("20-45-67", "12345678");
    const b = summariseBankDetails("204567", "1234 5678");
    expect(a.bankDetailsHash).toBeTruthy();
    expect(a.bankDetailsHash).toBe(b.bankDetailsHash);
    expect(a.bankAccountLast4).toBe("5678");
  });

  it("redacts raw bank sort code and full account number before storage", () => {
    const inv = makeInvoice({
      source_text: {
        vendor_name: "Severn Valley",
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
        bank_sort_code: "Sort Code: 20-45-67",
        bank_account_number: "Acct: 12345678",
      },
    });
    const redacted = redactBankDetailsForStorage(inv);
    expect(redacted.bank_sort_code).toBe("[REDACTED]");
    expect(redacted.bank_account_number).toBe("****5678");
    expect(redacted.source_text?.bank_account_number).toBe("****5678");
    expect(JSON.stringify(redacted)).not.toContain("20-45-67");
    expect(JSON.stringify(redacted)).not.toContain("12345678");
  });

  it("passes GREEN when bank details match earlier invoices from the same supplier", () => {
    const { bankDetailsHash, bankAccountLast4 } = summariseBankDetails("20-45-67", "12345678");
    const prev: ExistingInvoiceRecord = {
      id: "prev-1",
      created_at: "2026-11-01T10:00:00Z",
      decided_at: "2026-11-01T10:00:00Z",
      file_hash: "other-file-hash",
      file_name: "old.pdf",
      vendor_name: "Severn Valley Office Supplies Ltd",
      vendor_name_normalised: "severn valley office supplies",
      invoice_number: "SV-2026-0001",
      invoice_number_normalised: "SV20261",
      invoice_date: "2026-11-01",
      total_pence: 12000,
      currency: "GBP",
      status: "GREEN",
      decision: "approved",
      decided_by: "Sarah",
      bank_details_hash: bankDetailsHash,
      bank_account_last4: bankAccountLast4,
    };

    const res = validateInvoice(makeInvoice(), {
      today: new Date("2026-12-07"),
      fileHash: "new-file-hash",
      existingInvoices: [prev],
    });
    expect(res.status).toBe("GREEN");
  });

  it("raises a RED check when a known vendor changes bank details", () => {
    const oldSummary = summariseBankDetails("20-45-67", "12345678");
    const prev: ExistingInvoiceRecord = {
      id: "prev-1",
      created_at: "2026-11-01T10:00:00Z",
      decided_at: "2026-11-01T10:00:00Z",
      file_hash: "other-file-hash",
      file_name: "old.pdf",
      vendor_name: "Severn Valley Office Supplies Ltd",
      vendor_name_normalised: "severn valley office supplies",
      invoice_number: "SV-2026-0001",
      invoice_number_normalised: "SV20261",
      invoice_date: "2026-11-01",
      total_pence: 12000,
      currency: "GBP",
      status: "GREEN",
      decision: "approved",
      decided_by: "Sarah",
      bank_details_hash: oldSummary.bankDetailsHash,
      bank_account_last4: oldSummary.bankAccountLast4,
    };

    const changedInvoice = makeInvoice({
      bank_sort_code: "40-11-22",
      bank_account_number: "87654321",
    });

    const checks = detectBankDetailChange(changedInvoice, [prev]);
    expect(checks).toHaveLength(1);
    expect(checks[0].severity).toBe("error");
    expect(checks[0].message).toContain(
      "Bank details differ from previous invoices from this supplier. Verify by phone using a known number.",
    );

    const validated = validateInvoice(changedInvoice, {
      today: new Date("2026-12-07"),
      fileHash: "new-file-hash",
      existingInvoices: [prev],
    });
    expect(validated.status).toBe("RED");
  });

  it("allows override ONLY when bank_details_changed is the sole error (never for not-an-invoice or exact-file duplicates)", () => {
    expect(
      canOverrideBankChangeOnly([
        {
          id: "bank_details_changed",
          severity: "error",
          field: "bank_account_number",
          message: "Bank details differ...",
        },
        {
          id: "non_gbp_currency",
          severity: "warning",
          field: "currency",
          message: "Non GBP",
        },
      ]),
    ).toBe(true);

    expect(
      canOverrideBankChangeOnly([
        {
          id: "bank_details_changed",
          severity: "error",
          field: "bank_account_number",
          message: "Bank details differ...",
        },
        {
          id: "not_an_invoice",
          severity: "error",
          field: "document_type",
          message: "Not an invoice",
        },
      ]),
    ).toBe(false);

    expect(
      canOverrideBankChangeOnly([
        {
          id: "bank_details_changed",
          severity: "error",
          field: "bank_account_number",
          message: "Bank details differ...",
        },
        {
          id: "duplicate_exact_file_1",
          severity: "error",
          field: "invoice_number",
          message: "Exact file duplicate",
        },
      ]),
    ).toBe(false);
  });

  it("validates override note (>=20 chars) and distinct second approver", () => {
    expect(
      validateBankOverrideInput({
        note: "Too short",
        secondApprover: "Mark Evans",
        decidedBy: "Sarah Patel",
      }).ok,
    ).toBe(false);

    expect(
      validateBankOverrideInput({
        note: "Verified by phone with Jane on 0121-555-0100.",
        secondApprover: "Sarah Patel",
        decidedBy: "sarah patel",
      }).ok,
    ).toBe(false);

    expect(
      validateBankOverrideInput({
        note: "Verified by phone with Jane on 0121-555-0100.",
        secondApprover: "Mark Evans",
        decidedBy: "Sarah Patel",
      }),
    ).toEqual({ ok: true });
  });

  it("throws BankHashPepperMissingError in production when BANK_HASH_PEPPER is unset", () => {
    delete process.env.BANK_HASH_PEPPER;
    vi.stubEnv("NODE_ENV", "production");
    expect(() => summariseBankDetails("20-45-67", "12345678")).toThrow(
      BankHashPepperMissingError,
    );
  });

  it("does not scrub invoice_number or source_text.invoice_number when digits overlap bank details", () => {
    const inv = makeInvoice({
      invoice_number: "INV-204567",
      bank_sort_code: "20-45-67",
      bank_account_number: "20456789",
      source_text: {
        vendor_name: "Severn Valley",
        vendor_address: null,
        invoice_number: "Invoice Number: INV-204567",
        invoice_date: null,
        due_date: null,
        currency: null,
        po_number: null,
        line_items: null,
        subtotal: null,
        tax_amount: null,
        tax_rate: null,
        total: "TOTAL: £120.00",
        bank_sort_code: "Sort: 20-45-67",
        bank_account_number: "Acct: 20456789",
      },
    });
    const redacted = redactBankDetailsForStorage(inv);
    expect(redacted.invoice_number).toBe("INV-204567");
    expect(redacted.source_text?.invoice_number).toBe("Invoice Number: INV-204567");
    expect(redacted.bank_sort_code).toBe("[REDACTED]");
    expect(redacted.bank_account_number).toBe("****6789");
  });
});
