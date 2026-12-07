import { describe, expect, it } from "vitest";
import { normaliseInvoiceNumber, normaliseVendor } from "@/lib/normalise";

describe("normaliseVendor", () => {
  it("lowercases, trims, strips punctuation, and collapses spaces", () => {
    expect(normaliseVendor("  Thames   Valley,  Supplies!  ")).toBe(
      "thames valley supplies",
    );
    expect(normaliseVendor("O'Connor & Sons")).toBe("oconnor sons");
  });

  it("drops corporate suffixes like ltd, limited, plc, llp, inc", () => {
    expect(normaliseVendor("Acme Services Ltd.")).toBe("acme services");
    expect(normaliseVendor("Acme Services Limited")).toBe("acme services");
    expect(normaliseVendor("City Utilities PLC")).toBe("city utilities");
    expect(normaliseVendor("Legal Partners LLP")).toBe("legal partners");
    expect(normaliseVendor("Northstar Systems, Inc.")).toBe("northstar systems");
  });

  it("returns empty string for null, undefined, or whitespace", () => {
    expect(normaliseVendor(null)).toBe("");
    expect(normaliseVendor(undefined)).toBe("");
    expect(normaliseVendor("   ")).toBe("");
  });
});

describe("normaliseInvoiceNumber", () => {
  it("uppercases, strips spaces/dashes/slashes and leading zeros", () => {
    expect(normaliseInvoiceNumber("INV-0042")).toBe("INV42");
    expect(normaliseInvoiceNumber("inv 42")).toBe("INV42");
    expect(normaliseInvoiceNumber("INV/42")).toBe("INV42");
    expect(normaliseInvoiceNumber("  inv-00042/001 ")).toBe("INV421");
  });

  it("handles all-numeric and zero-only invoice numbers", () => {
    expect(normaliseInvoiceNumber("000123")).toBe("123");
    expect(normaliseInvoiceNumber("000")).toBe("0");
  });

  it("keeps distinct numeric values separate (INV-100 vs INV-1000 must not match)", () => {
    expect(normaliseInvoiceNumber("INV-100")).toBe("INV100");
    expect(normaliseInvoiceNumber("INV-1000")).toBe("INV1000");
    expect(normaliseInvoiceNumber("INV-100")).not.toBe(
      normaliseInvoiceNumber("INV-1000"),
    );
  });

  it("returns empty string for null, undefined, or empty", () => {
    expect(normaliseInvoiceNumber(null)).toBe("");
    expect(normaliseInvoiceNumber("")).toBe("");
    expect(normaliseInvoiceNumber("   ")).toBe("");
  });
});
