import { GoogleGenAI, Type, type Schema } from "@google/genai";
import type { AllowedMimeType } from "@/lib/constants";
import { compareSecondOpinion } from "@/lib/second-opinion";
import type {
  ConfidenceLevel,
  ExtractedInvoice,
  ExtractedLineItem,
  FieldConfidence,
  FieldNotes,
  FieldSourceText,
  ValidationCheck,
} from "@/lib/types";

export const GEMINI_TIMEOUT_MS = 45_000;

const VALID_CONFIDENCE = new Set<ConfidenceLevel>(["low", "medium", "high"]);

const CONFIDENCE_KEYS: ReadonlyArray<keyof FieldConfidence> = [
  "vendor_name",
  "vendor_address",
  "invoice_number",
  "invoice_date",
  "due_date",
  "currency",
  "po_number",
  "line_items",
  "subtotal",
  "tax_amount",
  "tax_rate",
  "total",
];

function asNullableString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "string") return val;
  throw new Error("GEMINI_INVALID_SHAPE");
}

function asNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  throw new Error("GEMINI_INVALID_SHAPE");
}

/**
 * Parses and validates the JSON response returned by Gemini before passing it
 * to validation, UI state, or Postgres.
 */
export function parseAndValidateExtraction(rawText: string): ExtractedInvoice {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("GEMINI_INVALID_JSON");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("GEMINI_INVALID_SHAPE");
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.is_invoice !== "boolean") {
    throw new Error("GEMINI_INVALID_SHAPE");
  }
  if (!Array.isArray(obj.line_items)) {
    throw new Error("GEMINI_INVALID_SHAPE");
  }
  if (
    typeof obj.confidence !== "object" ||
    obj.confidence === null ||
    Array.isArray(obj.confidence)
  ) {
    throw new Error("GEMINI_INVALID_SHAPE");
  }
  if (
    typeof obj.notes !== "object" ||
    obj.notes === null ||
    Array.isArray(obj.notes)
  ) {
    throw new Error("GEMINI_INVALID_SHAPE");
  }

  const lineItems: ExtractedLineItem[] = obj.line_items.map((rawItem) => {
    if (typeof rawItem !== "object" || rawItem === null || Array.isArray(rawItem)) {
      throw new Error("GEMINI_INVALID_SHAPE");
    }
    const item = rawItem as Record<string, unknown>;
    return {
      description: asNullableString(item.description),
      quantity: asNullableNumber(item.quantity),
      unit_price: asNullableNumber(item.unit_price),
      line_total: asNullableNumber(item.line_total),
    };
  });

  const rawConf = obj.confidence as Record<string, unknown>;
  const confidence = {} as FieldConfidence;
  for (const key of CONFIDENCE_KEYS) {
    const val = rawConf[key];
    if (typeof val !== "string" || !VALID_CONFIDENCE.has(val as ConfidenceLevel)) {
      throw new Error("GEMINI_INVALID_SHAPE");
    }
    confidence[key] = val as ConfidenceLevel;
  }

  const rawNotes = obj.notes as Record<string, unknown>;
  const notes = {} as FieldNotes;
  for (const key of CONFIDENCE_KEYS) {
    notes[key] = asNullableString(rawNotes[key]);
  }
  notes.general = asNullableString(rawNotes.general);

  const rawSource =
    typeof obj.source_text === "object" &&
    obj.source_text !== null &&
    !Array.isArray(obj.source_text)
      ? (obj.source_text as Record<string, unknown>)
      : {};
  const source_text = {
    bank_sort_code: asNullableString(rawSource.bank_sort_code),
    bank_account_number: asNullableString(rawSource.bank_account_number),
  } as FieldSourceText;
  for (const key of CONFIDENCE_KEYS) {
    source_text[key] = asNullableString(rawSource[key]);
  }

  return {
    is_invoice: obj.is_invoice,
    document_type: asNullableString(obj.document_type),
    vendor_name: asNullableString(obj.vendor_name),
    vendor_address: asNullableString(obj.vendor_address),
    invoice_number: asNullableString(obj.invoice_number),
    invoice_date: asNullableString(obj.invoice_date),
    invoice_date_raw: asNullableString(obj.invoice_date_raw),
    due_date: asNullableString(obj.due_date),
    due_date_raw: asNullableString(obj.due_date_raw),
    currency: asNullableString(obj.currency),
    po_number: asNullableString(obj.po_number),
    bank_sort_code: asNullableString(obj.bank_sort_code),
    bank_account_number: asNullableString(obj.bank_account_number),
    line_items: lineItems,
    subtotal: asNullableNumber(obj.subtotal),
    tax_amount: asNullableNumber(obj.tax_amount),
    tax_rate: asNullableNumber(obj.tax_rate),
    total: asNullableNumber(obj.total),
    confidence,
    notes,
    source_text,
  };
}

const CONFIDENCE_SCHEMA: Schema = {
  type: Type.STRING,
  enum: ["low", "medium", "high"],
  description: "Extraction confidence: low, medium, or high.",
};

const NULLABLE_NOTE_SCHEMA: Schema = {
  type: Type.STRING,
  nullable: true,
  description:
    "Explanation if the field is unreadable, cropped, ambiguous, or missing; otherwise null.",
};

const INVOICE_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    is_invoice: {
      type: Type.BOOLEAN,
      description:
        "True only if this document is a supplier invoice (or VAT invoice) requesting payment. False for quotes, purchase orders, delivery notes, statements, letters, or unrelated documents.",
    },
    document_type: {
      type: Type.STRING,
      nullable: true,
      description:
        'Short classification such as "invoice", "credit_note", "quote", "purchase_order", "delivery_note", "statement", "receipt", or "other".',
    },
    vendor_name: {
      type: Type.STRING,
      nullable: true,
      description: "Supplier / vendor legal or trading name. Null if not visible.",
    },
    vendor_address: {
      type: Type.STRING,
      nullable: true,
      description: "Supplier postal address as a single formatted string. Null if not visible.",
    },
    invoice_number: {
      type: Type.STRING,
      nullable: true,
      description: "Invoice reference or number. Null if not visible.",
    },
    invoice_date: {
      type: Type.STRING,
      nullable: true,
      description:
        "Invoice issue date normalized to YYYY-MM-DD (assume UK DD/MM/YYYY for numeric slash/dash dates). Null if missing or unreadable.",
    },
    invoice_date_raw: {
      type: Type.STRING,
      nullable: true,
      description: "Exact invoice date string as printed on the document, or null.",
    },
    due_date: {
      type: Type.STRING,
      nullable: true,
      description:
        "Payment due date normalized to YYYY-MM-DD (assume UK DD/MM/YYYY for numeric slash/dash dates). Null if missing or unreadable.",
    },
    due_date_raw: {
      type: Type.STRING,
      nullable: true,
      description: "Exact due date string as printed on the document, or null.",
    },
    currency: {
      type: Type.STRING,
      nullable: true,
      description:
        "Three-letter ISO 4217 currency code (e.g. GBP, EUR, USD). Map £ to GBP. Null if unclear.",
    },
    po_number: {
      type: Type.STRING,
      nullable: true,
      description: "Customer / council purchase order (PO) number if printed, else null.",
    },
    bank_sort_code: {
      type: Type.STRING,
      nullable: true,
      description: "Supplier UK bank sort code if printed (e.g. 12-34-56), else null.",
    },
    bank_account_number: {
      type: Type.STRING,
      nullable: true,
      description: "Supplier bank account number (or IBAN) if printed, else null.",
    },
    line_items: {
      type: Type.ARRAY,
      description: "Individual line items listed on the invoice. Empty array if none found.",
      items: {
        type: Type.OBJECT,
        properties: {
          description: {
            type: Type.STRING,
            nullable: true,
            description: "Item or service description. Null if unreadable.",
          },
          quantity: {
            type: Type.NUMBER,
            nullable: true,
            description: "Numeric quantity, or null if not stated.",
          },
          unit_price: {
            type: Type.NUMBER,
            nullable: true,
            description: "Unit price before tax as a decimal number, or null if not stated.",
          },
          line_total: {
            type: Type.NUMBER,
            nullable: true,
            description: "Line total amount as a decimal number, or null if not stated.",
          },
        },
        required: ["description", "quantity", "unit_price", "line_total"],
      },
    },
    subtotal: {
      type: Type.NUMBER,
      nullable: true,
      description: "Net subtotal before tax/VAT as a decimal number, or null if not stated.",
    },
    tax_amount: {
      type: Type.NUMBER,
      nullable: true,
      description: "Total tax/VAT amount as a decimal number, or null if not stated.",
    },
    tax_rate: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Tax/VAT percentage as a number (e.g. 20 for 20% VAT), or null if not stated or mixed.",
    },
    total: {
      type: Type.NUMBER,
      nullable: true,
      description: "Grand total payable including tax as a decimal number, or null if not stated.",
    },
    confidence: {
      type: Type.OBJECT,
      description: "Per-field confidence rating.",
      properties: {
        vendor_name: CONFIDENCE_SCHEMA,
        vendor_address: CONFIDENCE_SCHEMA,
        invoice_number: CONFIDENCE_SCHEMA,
        invoice_date: CONFIDENCE_SCHEMA,
        due_date: CONFIDENCE_SCHEMA,
        currency: CONFIDENCE_SCHEMA,
        po_number: CONFIDENCE_SCHEMA,
        line_items: CONFIDENCE_SCHEMA,
        subtotal: CONFIDENCE_SCHEMA,
        tax_amount: CONFIDENCE_SCHEMA,
        tax_rate: CONFIDENCE_SCHEMA,
        total: CONFIDENCE_SCHEMA,
      },
      required: [
        "vendor_name",
        "vendor_address",
        "invoice_number",
        "invoice_date",
        "due_date",
        "currency",
        "po_number",
        "line_items",
        "subtotal",
        "tax_amount",
        "tax_rate",
        "total",
      ],
    },
    notes: {
      type: Type.OBJECT,
      description: "Per-field notes explaining anything unreadable, cropped, or ambiguous.",
      properties: {
        vendor_name: NULLABLE_NOTE_SCHEMA,
        vendor_address: NULLABLE_NOTE_SCHEMA,
        invoice_number: NULLABLE_NOTE_SCHEMA,
        invoice_date: NULLABLE_NOTE_SCHEMA,
        due_date: NULLABLE_NOTE_SCHEMA,
        currency: NULLABLE_NOTE_SCHEMA,
        po_number: NULLABLE_NOTE_SCHEMA,
        line_items: NULLABLE_NOTE_SCHEMA,
        subtotal: NULLABLE_NOTE_SCHEMA,
        tax_amount: NULLABLE_NOTE_SCHEMA,
        tax_rate: NULLABLE_NOTE_SCHEMA,
        total: NULLABLE_NOTE_SCHEMA,
        general: NULLABLE_NOTE_SCHEMA,
      },
      required: [
        "vendor_name",
        "vendor_address",
        "invoice_number",
        "invoice_date",
        "due_date",
        "currency",
        "po_number",
        "line_items",
        "subtotal",
        "tax_amount",
        "tax_rate",
        "total",
        "general",
      ],
    },
    source_text: {
      type: Type.OBJECT,
      description:
        "Short verbatim snippet/quote from the document where each field was read from, or null if absent.",
      properties: {
        vendor_name: NULLABLE_NOTE_SCHEMA,
        vendor_address: NULLABLE_NOTE_SCHEMA,
        invoice_number: NULLABLE_NOTE_SCHEMA,
        invoice_date: NULLABLE_NOTE_SCHEMA,
        due_date: NULLABLE_NOTE_SCHEMA,
        currency: NULLABLE_NOTE_SCHEMA,
        po_number: NULLABLE_NOTE_SCHEMA,
        bank_sort_code: NULLABLE_NOTE_SCHEMA,
        bank_account_number: NULLABLE_NOTE_SCHEMA,
        line_items: NULLABLE_NOTE_SCHEMA,
        subtotal: NULLABLE_NOTE_SCHEMA,
        tax_amount: NULLABLE_NOTE_SCHEMA,
        tax_rate: NULLABLE_NOTE_SCHEMA,
        total: NULLABLE_NOTE_SCHEMA,
      },
      required: [
        "vendor_name",
        "vendor_address",
        "invoice_number",
        "invoice_date",
        "due_date",
        "currency",
        "po_number",
        "bank_sort_code",
        "bank_account_number",
        "line_items",
        "subtotal",
        "tax_amount",
        "tax_rate",
        "total",
      ],
    },
  },
  required: [
    "is_invoice",
    "document_type",
    "vendor_name",
    "vendor_address",
    "invoice_number",
    "invoice_date",
    "invoice_date_raw",
    "due_date",
    "due_date_raw",
    "currency",
    "po_number",
    "bank_sort_code",
    "bank_account_number",
    "line_items",
    "subtotal",
    "tax_amount",
    "tax_rate",
    "total",
    "confidence",
    "notes",
    "source_text",
  ],
};

const EXTRACTION_PROMPT = `You are an invoice data extraction assistant for a UK city council accounts payable team.

Carefully examine the attached document and extract all invoice fields matching the JSON schema.

Rules:
1. NEVER guess, fabricate, or extrapolate missing values. If a field is absent, blank, illegible, or cut off, return null for that field.
2. Set is_invoice to true ONLY if the document is an actual supplier invoice requesting payment. If it is a purchase order, quotation, delivery note, statement, receipt, letter, or unrelated document, set is_invoice to false and explain in notes.general.
3. For dates:
   - Put the exact printed text in invoice_date_raw / due_date_raw.
   - Normalize invoice_date / due_date to YYYY-MM-DD, assuming UK DD/MM/YYYY format for numeric dates like 04/05/2026.
   - If a numeric date is ambiguous (both day and month <= 12, e.g. 03/04/2026), mention the ambiguity in notes.invoice_date / notes.due_date.
4. For monetary values (unit_price, line_total, subtotal, tax_amount, total), return plain decimal numbers without currency symbols. Do not recalculate or "fix" numbers that don't add up — extract exactly what is printed so downstream validation can audit them.
5. Set confidence to "low", "medium", or "high" for every field:
   - "high": clearly printed and unambiguous.
   - "medium": minor formatting ambiguity or slightly blurry text.
   - "low": missing, illegible, handwritten, cropped, or uncertain.
6. Use notes to record anything unreadable, ambiguous, or unusual (or null if clear).
7. If bank payment details (sort code / bank account number) are printed on the invoice, extract them into bank_sort_code / bank_account_number; otherwise null.
8. In source_text, include a short verbatim quote of the printed text line/fragment from which each field was read (or null if missing).`;

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-2.5-flash-lite";
export const MAX_RETRIES_PER_MODEL = 2;

export type GeminiErrorCode =
  | "GEMINI_API_KEY_MISSING"
  | "GEMINI_BAD_KEY"
  | "GEMINI_QUOTA"
  | "GEMINI_UNAVAILABLE"
  | "GEMINI_MODEL_NOT_FOUND"
  | "GEMINI_TIMEOUT"
  | "GEMINI_EMPTY_RESPONSE"
  | "GEMINI_INVALID_JSON"
  | "GEMINI_INVALID_SHAPE"
  | "GEMINI_ERROR";

export class GeminiExtractionError extends Error {
  readonly code: GeminiErrorCode;

  constructor(code: GeminiErrorCode, message?: string) {
    super(message ?? code);
    this.name = "GeminiExtractionError";
    this.code = code;
  }
}

export function getConfiguredGeminiModels(): {
  primary: string;
  fallback: string;
  candidates: string[];
} {
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const fallback =
    process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;
  const candidates = primary === fallback ? [primary] : [primary, fallback];
  return { primary, fallback, candidates };
}

export function classifyGeminiError(err: unknown): GeminiErrorCode {
  if (err instanceof GeminiExtractionError) {
    return err.code;
  }
  if (err instanceof Error) {
    if (
      err.message === "GEMINI_TIMEOUT" ||
      err.name === "TimeoutError" ||
      err.name === "AbortError"
    ) {
      return "GEMINI_TIMEOUT";
    }
    if (err.message === "GEMINI_API_KEY_MISSING") return "GEMINI_API_KEY_MISSING";
    if (err.message === "GEMINI_EMPTY_RESPONSE") return "GEMINI_EMPTY_RESPONSE";
    if (err.message === "GEMINI_INVALID_JSON") return "GEMINI_INVALID_JSON";
    if (err.message === "GEMINI_INVALID_SHAPE") return "GEMINI_INVALID_SHAPE";
  }

  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : NaN;
  const msg = err instanceof Error ? err.message.toLowerCase() : "";

  if (status === 401 || status === 403 || msg.includes("api key") || msg.includes("permission")) {
    return "GEMINI_BAD_KEY";
  }
  if (status === 429 || msg.includes("resource_exhausted") || msg.includes("quota") || msg.includes("rate limit")) {
    return "GEMINI_QUOTA";
  }
  if (status === 503 || status === 500 || msg.includes("unavailable") || msg.includes("overloaded")) {
    return "GEMINI_UNAVAILABLE";
  }
  if (status === 404 || msg.includes("not found") || msg.includes("is not supported")) {
    return "GEMINI_MODEL_NOT_FOUND";
  }

  return "GEMINI_ERROR";
}

function isRetryableCode(code: GeminiErrorCode): boolean {
  return code === "GEMINI_QUOTA" || code === "GEMINI_UNAVAILABLE";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runWithRetriesAndFallback<T>(params: {
  models: string[];
  maxRetries?: number;
  baseDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  invoke: (model: string) => Promise<T>;
}): Promise<{ result: T; model: string }> {
  const maxRetries = params.maxRetries ?? MAX_RETRIES_PER_MODEL;
  const baseDelayMs = params.baseDelayMs ?? 800;
  const wait = params.sleepFn ?? sleep;

  let lastCode: GeminiErrorCode = "GEMINI_ERROR";

  for (const model of params.models) {
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const result = await params.invoke(model);
        return { result, model };
      } catch (err) {
        lastCode = classifyGeminiError(err);

        // Immediately fail on bad API key or timeout
        if (lastCode === "GEMINI_BAD_KEY" || lastCode === "GEMINI_API_KEY_MISSING") {
          throw new GeminiExtractionError(lastCode);
        }

        // If model is not found (404), skip remaining retries on this model and try fallback
        if (lastCode === "GEMINI_MODEL_NOT_FOUND") {
          break;
        }

        // Retry on 429/503 with exponential backoff
        if (isRetryableCode(lastCode) && attempt < maxRetries) {
          await wait(baseDelayMs * Math.pow(2, attempt));
          continue;
        }

        // Exhausted retries for this model; allow fallback if another model exists
        if (lastCode === "GEMINI_QUOTA" || lastCode === "GEMINI_UNAVAILABLE") {
          break;
        }

        throw new GeminiExtractionError(lastCode);
      }
    }
  }

  throw new GeminiExtractionError(lastCode);
}

async function callWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new GeminiExtractionError("GEMINI_TIMEOUT"));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function isSecondOpinionEnabled(): boolean {
  return process.env.ENABLE_SECOND_OPINION?.trim().toLowerCase() === "true";
}

export async function extractInvoiceWithGemini(params: {
  buffer: Buffer;
  mimeType: AllowedMimeType;
  temperature?: number;
}): Promise<{ extraction: ExtractedInvoice; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiExtractionError("GEMINI_API_KEY_MISSING");
  }

  const { candidates } = getConfiguredGeminiModels();
  const ai = new GoogleGenAI({ apiKey });

  const { result: extraction, model } = await runWithRetriesAndFallback({
    models: candidates,
    invoke: async (candidateModel) => {
      const response = await callWithTimeout(
        ai.models.generateContent({
          model: candidateModel,
          contents: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.buffer.toString("base64"),
              },
            },
            {
              text: EXTRACTION_PROMPT,
            },
          ],
          config: {
            temperature: params.temperature ?? 0,
            abortSignal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
            responseMimeType: "application/json",
            responseSchema: INVOICE_EXTRACTION_SCHEMA,
          },
        }),
        GEMINI_TIMEOUT_MS,
      );

      if (!response.text) {
        throw new GeminiExtractionError("GEMINI_EMPTY_RESPONSE");
      }

      return parseAndValidateExtraction(response.text);
    },
  });

  return { extraction, model };
}

/**
 * Runs primary extraction and, when ENABLE_SECOND_OPINION=true, performs a
 * second independent extraction to verify vendor_name, invoice_number, and total.
 */
export async function extractInvoiceWithOptionalSecondOpinion(params: {
  buffer: Buffer;
  mimeType: AllowedMimeType;
}): Promise<{
  extraction: ExtractedInvoice;
  model: string;
  secondOpinionEnabled: boolean;
  secondOpinionModel: string | null;
  secondOpinionChecks: ValidationCheck[];
}> {
  const primary = await extractInvoiceWithGemini(params);
  const secondOpinionEnabled = isSecondOpinionEnabled();

  if (!secondOpinionEnabled || !primary.extraction.is_invoice) {
    return {
      extraction: primary.extraction,
      model: primary.model,
      secondOpinionEnabled,
      secondOpinionModel: null,
      secondOpinionChecks: [],
    };
  }

  try {
    const secondary = await extractInvoiceWithGemini({
      ...params,
      temperature: 0.1,
    });
    const secondOpinionChecks = compareSecondOpinion(
      primary.extraction,
      secondary.extraction,
    );
    return {
      extraction: primary.extraction,
      model: primary.model,
      secondOpinionEnabled: true,
      secondOpinionModel: secondary.model,
      secondOpinionChecks,
    };
  } catch {
    return {
      extraction: primary.extraction,
      model: primary.model,
      secondOpinionEnabled: true,
      secondOpinionModel: null,
      secondOpinionChecks: [
        {
          id: "second_opinion_unavailable",
          severity: "warning",
          field: "total",
          message:
            "Second-opinion verification could not complete; verify vendor, invoice number, and total manually.",
        },
      ],
    };
  }
}

/**
 * Lightweight 1-token connectivity test used by GET /api/health.
 */
export async function testGeminiConnection(): Promise<{
  ok: boolean;
  model: string | null;
  message: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      model: null,
      message: "GEMINI_API_KEY is not set.",
    };
  }

  const { candidates } = getConfiguredGeminiModels();
  const ai = new GoogleGenAI({ apiKey });

  try {
    const { model } = await runWithRetriesAndFallback({
      models: candidates,
      maxRetries: 0,
      invoke: async (candidateModel) => {
        const res = await callWithTimeout(
          ai.models.generateContent({
            model: candidateModel,
            contents: "Reply OK",
            config: {
              maxOutputTokens: 1,
              temperature: 0,
              abortSignal: AbortSignal.timeout(10_000),
            },
          }),
          10_000,
        );
        return res;
      },
    });
    return {
      ok: true,
      model,
      message: `Connected (${model})`,
    };
  } catch (err) {
    const code = classifyGeminiError(err);
    const messages: Record<GeminiErrorCode, string> = {
      GEMINI_API_KEY_MISSING: "GEMINI_API_KEY is not set.",
      GEMINI_BAD_KEY: "API key rejected (401/403).",
      GEMINI_QUOTA: "Quota or rate limit exceeded (429).",
      GEMINI_UNAVAILABLE: "Gemini service unavailable (503).",
      GEMINI_MODEL_NOT_FOUND: "Configured Gemini model not found (404).",
      GEMINI_TIMEOUT: "Health check timed out.",
      GEMINI_EMPTY_RESPONSE: "Empty response from Gemini.",
      GEMINI_INVALID_JSON: "Invalid JSON response.",
      GEMINI_INVALID_SHAPE: "Unexpected response shape.",
      GEMINI_ERROR: "Gemini connection failed.",
    };
    return {
      ok: false,
      model: candidates[0] ?? null,
      message: messages[code],
    };
  }
}
