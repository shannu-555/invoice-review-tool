import { NextResponse } from "next/server";
import { DatabaseUnavailableError, getInvoiceById } from "@/lib/db";

export const runtime = "nodejs";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Invalid invoice record ID." },
        { status: 400 },
      );
    }

    const invoice = await getInvoiceById(id);
    if (!invoice) {
      return NextResponse.json(
        { error: "Invoice record not found." },
        { status: 404 },
      );
    }

    return NextResponse.json({ invoice });
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: err.message, dbUnavailable: true },
        { status: 503 },
      );
    }
    console.error("[api/invoices/[id]] fetch_failed", {
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to load invoice audit detail." },
      { status: 500 },
    );
  }
}
