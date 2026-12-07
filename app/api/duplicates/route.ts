import { NextResponse } from "next/server";
import { BankHashPepperMissingError, summariseBankDetails } from "@/lib/bank";
import { DatabaseUnavailableError, findDuplicateCandidates } from "@/lib/db";
import { normaliseVendor } from "@/lib/normalise";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      fileHash?: unknown;
      vendorName?: unknown;
      bankSortCode?: unknown;
      bankAccountNumber?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 },
      );
    }

    const fileHash = typeof body.fileHash === "string" ? body.fileHash.trim() : "";
    const vendorName = typeof body.vendorName === "string" ? body.vendorName : null;
    const vendorNameNormalised = normaliseVendor(vendorName);

    const bankSortCode =
      typeof body.bankSortCode === "string" ? body.bankSortCode : null;
    const bankAccountNumber =
      typeof body.bankAccountNumber === "string" ? body.bankAccountNumber : null;
    const { bankDetailsHash, bankAccountLast4 } = summariseBankDetails(
      bankSortCode,
      bankAccountNumber,
    );

    if (fileHash.length > 128) {
      return NextResponse.json(
        { error: "Invalid file hash." },
        { status: 400 },
      );
    }

    const candidates = await findDuplicateCandidates({
      fileHash,
      vendorNameNormalised,
    });

    console.info("[api/duplicates] lookup_complete", {
      candidateCount: candidates.length,
    });

    return NextResponse.json({
      candidates,
      bankDetailsHash,
      bankAccountLast4,
    });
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
    console.error("[api/duplicates] lookup_failed", {
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to check duplicate invoices." },
      { status: 500 },
    );
  }
}
