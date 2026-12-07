import { NextResponse } from "next/server";
import {
  BankHashPepperMissingError,
  canOverrideBankChangeOnly,
  summariseBankDetails,
  validateBankOverrideInput,
} from "@/lib/bank";
import {
  DatabaseUnavailableError,
  findDuplicateCandidates,
  getHistoryDashboardStats,
  insertInvoiceDecision,
  listInvoices,
} from "@/lib/db";
import { diffInvoice } from "@/lib/diff";
import { toPence } from "@/lib/money";
import { normaliseInvoiceNumber, normaliseVendor } from "@/lib/normalise";
import type {
  ExtractedInvoice,
  InvoiceDecision,
  TriageStatus,
  ValidationCheck,
} from "@/lib/types";
import { validateInvoice } from "@/lib/validate";

export const runtime = "nodejs";

const VALID_STATUSES = new Set<TriageStatus>(["GREEN", "AMBER", "RED"]);
const VALID_DECISIONS = new Set<InvoiceDecision>(["approved", "rejected"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status")?.trim() || undefined;
    const decisionParam = searchParams.get("decision")?.trim() || undefined;

    if (statusParam && !VALID_STATUSES.has(statusParam as TriageStatus)) {
      return NextResponse.json(
        { error: "Invalid status filter. Must be GREEN, AMBER, or RED." },
        { status: 400 },
      );
    }

    if (decisionParam && !VALID_DECISIONS.has(decisionParam as InvoiceDecision)) {
      return NextResponse.json(
        { error: "Invalid decision filter. Must be approved or rejected." },
        { status: 400 },
      );
    }

    const [invoices, stats] = await Promise.all([
      listInvoices({
        status: statusParam as TriageStatus | undefined,
        decision: decisionParam as InvoiceDecision | undefined,
      }),
      getHistoryDashboardStats(),
    ]);

    console.info("[api/invoices] list_complete", { count: invoices.length });
    return NextResponse.json({ invoices, stats });
  } catch (err) {
    if (err instanceof BankHashPepperMissingError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    if (err instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: err.message, dbUnavailable: true },
        { status: 503 },
      );
    }
    console.error("[api/invoices] list_failed", {
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to load invoice history." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!isPlainObject(body)) {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const fileHash = typeof body.fileHash === "string" ? body.fileHash.trim() : "";
    const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
    const decision = body.decision;
    const decidedBy = typeof body.decidedBy === "string" ? body.decidedBy.trim() : "";
    const decisionReason =
      typeof body.decisionReason === "string" ? body.decisionReason.trim() : "";
    const warningsAcknowledged = body.warningsAcknowledged === true;
    const bankOverrideNote =
      typeof body.bankOverrideNote === "string" ? body.bankOverrideNote.trim() : "";
    const bankOverrideApprover =
      typeof body.bankOverrideApprover === "string"
        ? body.bankOverrideApprover.trim()
        : "";
    const secondOpinionChecks = Array.isArray(body.secondOpinionChecks)
      ? (body.secondOpinionChecks as ValidationCheck[]).filter(
          (c) =>
            isPlainObject(c) &&
            typeof c.id === "string" &&
            typeof c.message === "string" &&
            typeof c.field === "string",
        )
      : [];

    if (!fileHash || fileHash.length > 128) {
      return NextResponse.json(
        { error: "Missing or invalid fileHash." },
        { status: 400 },
      );
    }
    if (!fileName || fileName.length > 255) {
      return NextResponse.json(
        { error: "Missing or invalid fileName." },
        { status: 400 },
      );
    }
    if (typeof decision !== "string" || !VALID_DECISIONS.has(decision as InvoiceDecision)) {
      return NextResponse.json(
        { error: "Decision must be 'approved' or 'rejected'." },
        { status: 400 },
      );
    }
    if (decidedBy.length < 2 || decidedBy.length > 120) {
      return NextResponse.json(
        { error: "Please enter your name or initials (2–120 characters)." },
        { status: 400 },
      );
    }
    if (decision === "rejected" && decisionReason.length < 5) {
      return NextResponse.json(
        { error: "Rejection requires a reason of at least 5 characters." },
        { status: 400 },
      );
    }
    if (!isPlainObject(body.originalExtraction) || !isPlainObject(body.finalValues)) {
      return NextResponse.json(
        { error: "Missing originalExtraction or finalValues object." },
        { status: 400 },
      );
    }

    const originalExtraction = body.originalExtraction as unknown as ExtractedInvoice;
    const finalValues = body.finalValues as unknown as ExtractedInvoice;

    const vendorName =
      typeof finalValues.vendor_name === "string" && finalValues.vendor_name.trim()
        ? finalValues.vendor_name.trim()
        : null;
    const invoiceNumber =
      typeof finalValues.invoice_number === "string" && finalValues.invoice_number.trim()
        ? finalValues.invoice_number.trim()
        : null;
    const invoiceDate =
      typeof finalValues.invoice_date === "string" && finalValues.invoice_date.trim()
        ? finalValues.invoice_date.trim()
        : null;
    const currency =
      typeof finalValues.currency === "string" && finalValues.currency.trim()
        ? finalValues.currency.trim().toUpperCase()
        : null;

    const vendorNameNormalised = normaliseVendor(vendorName);
    const invoiceNumberNormalised = normaliseInvoiceNumber(invoiceNumber);
    const totalPence = toPence(finalValues.total);

    const { bankDetailsHash, bankAccountLast4 } = summariseBankDetails(
      finalValues.bank_sort_code,
      finalValues.bank_account_number,
    );

    // Re-check candidates right before saving to guard against concurrent duplicate or bank-change submissions.
    const candidates = await findDuplicateCandidates({
      fileHash,
      vendorNameNormalised,
    });

    const validation = validateInvoice(finalValues, {
      today: new Date(),
      fileHash,
      existingInvoices: candidates,
      secondOpinionChecks,
    });

    let recordedOverrideNote: string | null = null;
    let recordedOverrideApprover: string | null = null;

    if (decision === "approved") {
      if (validation.status === "RED") {
        const allowBankOverride = canOverrideBankChangeOnly(validation.checks);
        if (!allowBankOverride) {
          const hasDuplicate = validation.checks.some((c) =>
            c.id.startsWith("duplicate_"),
          );
          return NextResponse.json(
            {
              error: hasDuplicate
                ? "Cannot approve: a duplicate invoice was detected in the database (overrides are never permitted for duplicates or non-invoices)."
                : "Cannot approve an invoice with RED errors.",
              validation,
              candidates,
            },
            { status: 409 },
          );
        }

        const overrideCheck = validateBankOverrideInput({
          note: bankOverrideNote,
          secondApprover: bankOverrideApprover,
          decidedBy,
        });
        if (!overrideCheck.ok) {
          return NextResponse.json(
            {
              error: overrideCheck.error,
              validation,
              candidates,
            },
            { status: 400 },
          );
        }

        recordedOverrideNote = bankOverrideNote;
        recordedOverrideApprover = bankOverrideApprover;
      }

      if (validation.status === "AMBER" && !warningsAcknowledged) {
        return NextResponse.json(
          {
            error: "Please acknowledge all warnings before approving an AMBER invoice.",
            validation,
            candidates,
          },
          { status: 400 },
        );
      }
    }

    const editedFields = diffInvoice(originalExtraction, finalValues);

    const saved = await insertInvoiceDecision({
      file_hash: fileHash,
      file_name: fileName,
      vendor_name: vendorName,
      vendor_name_normalised: vendorNameNormalised,
      invoice_number: invoiceNumber,
      invoice_number_normalised: invoiceNumberNormalised,
      invoice_date: invoiceDate,
      total_pence: totalPence,
      currency,
      status: validation.status,
      decision: decision as InvoiceDecision,
      decision_reason:
        decision === "rejected"
          ? decisionReason
          : recordedOverrideNote
            ? `Bank change override verified: ${recordedOverrideNote}`
            : decisionReason ||
              (validation.status === "AMBER"
                ? "Clerk confirmed warnings."
                : "All automated checks passed."),
      decided_by: decidedBy,
      bank_details_hash: bankDetailsHash,
      bank_account_last4: bankAccountLast4,
      bank_override_note: recordedOverrideNote,
      bank_override_approver: recordedOverrideApprover,
      original_extraction: originalExtraction,
      final_values: finalValues,
      edited_fields: editedFields,
      checks: validation.checks,
    });

    console.info("[api/invoices] saved", {
      id: saved.id,
      status: saved.status,
      decision: saved.decision,
      editedCount: editedFields.length,
    });

    return NextResponse.json(
      { invoice: saved, validation },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof BankHashPepperMissingError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    if (err instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: err.message, dbUnavailable: true },
        { status: 503 },
      );
    }
    console.error("[api/invoices] save_failed", {
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to save invoice decision." },
      { status: 500 },
    );
  }
}
