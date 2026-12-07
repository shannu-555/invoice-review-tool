import { describe, expect, it } from "vitest";
import {
  classifyGeminiError,
  GeminiExtractionError,
  parseAndValidateExtraction,
  runWithRetriesAndFallback,
} from "@/lib/gemini";

const VALID_PAYLOAD = {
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
  line_items: [{ description: "Paper", quantity: 2, unit_price: 25, line_total: 50 }],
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
};

describe("parseAndValidateExtraction", () => {
  it("accepts valid structured JSON from Gemini", () => {
    const parsed = parseAndValidateExtraction(JSON.stringify(VALID_PAYLOAD));
    expect(parsed.is_invoice).toBe(true);
    expect(parsed.vendor_name).toBe("Thames Office Supplies Ltd");
    expect(parsed.line_items).toHaveLength(1);
  });

  it("throws GEMINI_INVALID_JSON on malformed JSON", () => {
    expect(() => parseAndValidateExtraction("{not valid json")).toThrow("GEMINI_INVALID_JSON");
  });

  it("throws GEMINI_INVALID_SHAPE when required fields or types are wrong", () => {
    expect(() =>
      parseAndValidateExtraction(JSON.stringify({ ...VALID_PAYLOAD, is_invoice: "yes" })),
    ).toThrow("GEMINI_INVALID_SHAPE");

    expect(() =>
      parseAndValidateExtraction(JSON.stringify({ ...VALID_PAYLOAD, line_items: null })),
    ).toThrow("GEMINI_INVALID_SHAPE");

    expect(() =>
      parseAndValidateExtraction(
        JSON.stringify({
          ...VALID_PAYLOAD,
          confidence: { ...VALID_PAYLOAD.confidence, total: "certain" },
        }),
      ),
    ).toThrow("GEMINI_INVALID_SHAPE");
  });
});

describe("Gemini retries, fallback, and error classification", () => {
  it("retries up to 2 times on 429/503 with exponential backoff and succeeds", async () => {
    const delays: number[] = [];
    let attempts = 0;

    const { result, model } = await runWithRetriesAndFallback({
      models: ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
      maxRetries: 2,
      baseDelayMs: 100,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
      invoke: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw Object.assign(new Error("Service unavailable"), { status: 503 });
        }
        return "ok";
      },
    });

    expect(result).toBe("ok");
    expect(model).toBe("gemini-2.5-flash");
    expect(attempts).toBe(3);
    expect(delays).toEqual([100, 200]);
  });

  it("falls back to secondary model when primary exhausts 429 retries", async () => {
    const calledModels: string[] = [];
    const { result, model } = await runWithRetriesAndFallback({
      models: ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
      maxRetries: 2,
      baseDelayMs: 10,
      sleepFn: async () => {},
      invoke: async (m) => {
        calledModels.push(m);
        if (m === "gemini-2.5-flash") {
          throw Object.assign(new Error("Quota exceeded"), { status: 429 });
        }
        return "fallback-ok";
      },
    });

    expect(result).toBe("fallback-ok");
    expect(model).toBe("gemini-2.5-flash-lite");
    expect(calledModels).toEqual([
      "gemini-2.5-flash",
      "gemini-2.5-flash",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
    ]);
  });

  it("immediately fails without retrying on 401/403 bad API key", async () => {
    let attempts = 0;
    await expect(
      runWithRetriesAndFallback({
        models: ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
        maxRetries: 2,
        sleepFn: async () => {},
        invoke: async () => {
          attempts += 1;
          throw Object.assign(new Error("API key not valid"), { status: 403 });
        },
      }),
    ).rejects.toMatchObject({ code: "GEMINI_BAD_KEY" });
    expect(attempts).toBe(1);
    expect(classifyGeminiError(new GeminiExtractionError("GEMINI_TIMEOUT"))).toBe(
      "GEMINI_TIMEOUT",
    );
  });
});
