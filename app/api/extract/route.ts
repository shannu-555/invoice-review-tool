import { createHash } from "crypto";
import { NextResponse } from "next/server";
import {
  isAllowedMimeType,
  matchesMagicBytes,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/constants";
import {
  classifyGeminiError,
  extractInvoiceWithOptionalSecondOpinion,
  type GeminiErrorCode,
} from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const GEMINI_ERROR_RESPONSES: Record<
  GeminiErrorCode,
  { status: number; message: string }
> = {
  GEMINI_API_KEY_MISSING: {
    status: 500,
    message:
      "Server configuration error: GEMINI_API_KEY is not set. Add it to .env.local and restart the dev server.",
  },
  GEMINI_BAD_KEY: {
    status: 502,
    message:
      "Gemini API key was rejected (invalid or unauthorized). Check GEMINI_API_KEY in .env.local.",
  },
  GEMINI_QUOTA: {
    status: 429,
    message:
      "Gemini API quota or rate limit exceeded (even after retries). Please wait a moment and try again.",
  },
  GEMINI_UNAVAILABLE: {
    status: 503,
    message:
      "Gemini extraction service is temporarily unavailable (503). Please try again shortly.",
  },
  GEMINI_MODEL_NOT_FOUND: {
    status: 502,
    message:
      "Configured Gemini model and fallback model were not found. Check GEMINI_MODEL in .env.local.",
  },
  GEMINI_TIMEOUT: {
    status: 504,
    message:
      "Invoice extraction timed out (45s) waiting for Gemini. Please try a smaller or clearer file.",
  },
  GEMINI_EMPTY_RESPONSE: {
    status: 502,
    message: "Gemini returned an empty response. Please try again.",
  },
  GEMINI_INVALID_JSON: {
    status: 502,
    message:
      "Gemini returned invalid JSON that could not be parsed. Please try again.",
  },
  GEMINI_INVALID_SHAPE: {
    status: 502,
    message:
      "Gemini returned an unexpected JSON structure. Please try uploading the invoice again.",
  },
  GEMINI_ERROR: {
    status: 502,
    message:
      "Could not extract invoice data from this file. Check your Gemini configuration and try again.",
  },
};

export async function POST(request: Request) {
  try {
    const rate = checkRateLimit(getClientIp(request));
    if (!rate.allowed) {
      console.warn("[api/extract] rate_limited");
      return NextResponse.json(
        {
          error:
            "Rate limit reached (20 invoice extractions per hour). Please wait and try again later.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rate.retryAfterSeconds),
          },
        },
      );
    }

    const formData = await request.formData();
    const entry = formData.get("file");

    if (!(entry instanceof File)) {
      return NextResponse.json(
        { error: "Please attach an invoice file (PDF, PNG, or JPG)." },
        { status: 400 },
      );
    }

    if (entry.size === 0) {
      return NextResponse.json(
        { error: "The uploaded file is empty." },
        { status: 400 },
      );
    }

    if (entry.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 4 MB size limit." },
        { status: 413 },
      );
    }

    const mimeType = entry.type.toLowerCase();
    if (!isAllowedMimeType(mimeType)) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Only PDF, PNG, and JPG/JPEG files are accepted.",
        },
        { status: 415 },
      );
    }

    const arrayBuffer = await entry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (!matchesMagicBytes(buffer, mimeType)) {
      return NextResponse.json(
        {
          error:
            "Invalid file: contents do not match the declared PDF, PNG, or JPG format.",
        },
        { status: 415 },
      );
    }

    const fileHash = createHash("sha256").update(buffer).digest("hex");

    const {
      extraction,
      model,
      secondOpinionEnabled,
      secondOpinionModel,
      secondOpinionChecks,
    } = await extractInvoiceWithOptionalSecondOpinion({
      buffer,
      mimeType,
    });

    // Log strictly non-PII operational metadata only.
    console.info("[api/extract] extraction_complete", {
      mimeType,
      sizeBytes: entry.size,
      lineItemCount: Array.isArray(extraction.line_items)
        ? extraction.line_items.length
        : 0,
      isInvoice: extraction.is_invoice,
      model,
      secondOpinionEnabled,
      secondOpinionDisagreements: secondOpinionChecks.length,
    });

    return NextResponse.json({
      extraction,
      secondOpinionChecks,
      meta: {
        fileHash,
        mimeType,
        sizeBytes: entry.size,
        model,
        secondOpinionEnabled,
        secondOpinionModel,
        extractedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    const code = classifyGeminiError(err);
    const mapped = GEMINI_ERROR_RESPONSES[code];

    // Log only non-PII error code.
    console.error("[api/extract] extraction_failed", { code });

    return NextResponse.json(
      { error: mapped.message, code },
      { status: mapped.status },
    );
  }
}
