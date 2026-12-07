import { NextResponse } from "next/server";
import { buildApprovedInvoicesCsv } from "@/lib/csv";
import {
  DatabaseUnavailableError,
  listApprovedInvoicesForExport,
} from "@/lib/db";
import type { TriageStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<TriageStatus>(["GREEN", "AMBER", "RED"]);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status")?.trim() || undefined;

    if (statusParam && !VALID_STATUSES.has(statusParam as TriageStatus)) {
      return NextResponse.json(
        { error: "Invalid status filter. Must be GREEN, AMBER, or RED." },
        { status: 400 },
      );
    }

    const rows = await listApprovedInvoicesForExport(
      statusParam as TriageStatus | undefined,
    );
    const csv = buildApprovedInvoicesCsv(rows);
    const dateStamp = new Date().toISOString().slice(0, 10);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="approved-invoices-${dateStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: err.message, dbUnavailable: true },
        { status: 503 },
      );
    }
    console.error("[api/invoices/export] export_failed", {
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to export approved invoices CSV." },
      { status: 500 },
    );
  }
}
