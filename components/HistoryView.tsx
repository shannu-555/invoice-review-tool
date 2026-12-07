"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import type {
  HistoryDashboardStats,
  StoredInvoiceDetail,
  StoredInvoiceSummary,
} from "@/lib/db";
import { formatMoney } from "@/lib/money";
import type { ExtractedInvoice, InvoiceDecision, TriageStatus } from "@/lib/types";

const COMPARISON_FIELDS: ReadonlyArray<{
  key: keyof Pick<
    ExtractedInvoice,
    | "vendor_name"
    | "vendor_address"
    | "invoice_number"
    | "invoice_date"
    | "due_date"
    | "currency"
    | "po_number"
    | "subtotal"
    | "tax_amount"
    | "tax_rate"
    | "total"
  >;
  label: string;
}> = [
  { key: "vendor_name", label: "Vendor name" },
  { key: "vendor_address", label: "Vendor address" },
  { key: "invoice_number", label: "Invoice number" },
  { key: "invoice_date", label: "Invoice date" },
  { key: "due_date", label: "Due date" },
  { key: "currency", label: "Currency" },
  { key: "po_number", label: "PO number" },
  { key: "subtotal", label: "Subtotal" },
  { key: "tax_amount", label: "Tax amount" },
  { key: "tax_rate", label: "Tax rate (%)" },
  { key: "total", label: "Total" },
];

function StatusPill({ status }: { status: TriageStatus }) {
  const styles: Record<TriageStatus, string> = {
    GREEN: "border-emerald-700 bg-emerald-50 text-emerald-950",
    AMBER: "border-amber-700 bg-amber-50 text-amber-950",
    RED: "border-red-700 bg-red-50 text-red-950",
  };
  const label: Record<TriageStatus, string> = {
    GREEN: "GREEN (Safe)",
    AMBER: "AMBER (Look)",
    RED: "RED (Blocked)",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-bold ${styles[status]}`}
    >
      {label[status]}
    </span>
  );
}

function DecisionPill({ decision }: { decision: InvoiceDecision }) {
  return decision === "approved" ? (
    <span className="inline-flex items-center rounded bg-emerald-800 px-2 py-0.5 text-xs font-semibold text-white">
      Approved
    </span>
  ) : (
    <span className="inline-flex items-center rounded bg-red-800 px-2 py-0.5 text-xs font-semibold text-white">
      Rejected
    </span>
  );
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  return String(val);
}

export default function HistoryView() {
  const searchParams = useSearchParams();
  const initialSelectedId = searchParams.get("id");

  const statusFilterId = useId();
  const decisionFilterId = useId();

  const [statusFilter, setStatusFilter] = useState<string>("");
  const [decisionFilter, setDecisionFilter] = useState<string>("");

  const [invoices, setInvoices] = useState<StoredInvoiceSummary[]>([]);
  const [stats, setStats] = useState<HistoryDashboardStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [detail, setDetail] = useState<StoredInvoiceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setIsLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (decisionFilter) params.set("decision", decisionFilter);
      const qs = params.toString();

      const res = await fetch(`/api/invoices${qs ? `?${qs}` : ""}`, {
        cache: "no-store",
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setListError(
          typeof payload?.error === "string"
            ? payload.error
            : `Could not load history (HTTP ${res.status}).`,
        );
        setInvoices([]);
        setStats(null);
        return;
      }

      setInvoices(
        Array.isArray(payload?.invoices)
          ? (payload.invoices as StoredInvoiceSummary[])
          : [],
      );
      setStats((payload?.stats as HistoryDashboardStats) ?? null);
    } catch {
      setListError("Network error while loading invoice history.");
      setInvoices([]);
      setStats(null);
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, decisionFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setDetailError(
          typeof payload?.error === "string"
            ? payload.error
            : `Failed to load audit detail (HTTP ${res.status}).`,
        );
        setDetail(null);
        return;
      }
      setDetail(payload.invoice as StoredInvoiceDetail);
    } catch {
      setDetailError("Network error while loading invoice audit detail.");
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialSelectedId) {
      void loadDetail(initialSelectedId);
    }
  }, [initialSelectedId, loadDetail]);

  const editedFieldSet = new Set(
    detail?.edited_fields.map((f) => f.field) ?? [],
  );

  const exportUrl = statusFilter
    ? `/api/invoices/export?status=${encodeURIComponent(statusFilter)}`
    : "/api/invoices/export";

  return (
    <div className="space-y-6">
      {/* Summary Dashboard */}
      {stats && (
        <section
          aria-labelledby="dashboard-heading"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <h2 id="dashboard-heading" className="sr-only">
            Accounts Payable Triage Summary
          </h2>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Status Breakdown ({stats.totalCount} total)
            </p>
            <dl className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-bold">
              <div className="rounded border border-emerald-700/40 bg-emerald-50 px-2 py-1 text-emerald-950">
                <dt className="sr-only">GREEN</dt>
                <dd>GREEN: {stats.byStatus.GREEN}</dd>
              </div>
              <div className="rounded border border-amber-700/40 bg-amber-50 px-2 py-1 text-amber-950">
                <dt className="sr-only">AMBER</dt>
                <dd>AMBER: {stats.byStatus.AMBER}</dd>
              </div>
              <div className="rounded border border-red-700/40 bg-red-50 px-2 py-1 text-red-950">
                <dt className="sr-only">RED</dt>
                <dd>RED: {stats.byStatus.RED}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Decisions Recorded
            </p>
            <div className="mt-2 flex items-baseline gap-4">
              <div>
                <p className="text-2xl font-bold text-emerald-800">
                  {stats.byDecision.approved}
                </p>
                <p className="text-xs font-medium text-slate-600">Approved</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-red-800">
                  {stats.byDecision.rejected}
                </p>
                <p className="text-xs font-medium text-slate-600">Rejected</p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Duplicates Caught
            </p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {stats.duplicatesCaught}
            </p>
            <p className="text-xs text-slate-600">
              Invoices flagged by Rules A, B, or C
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Fields Edited by Clerks
            </p>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {stats.fieldsEdited}
            </p>
            <p className="text-xs text-slate-600">
              Total manual corrections recorded
            </p>
          </div>
        </section>
      )}

      <section
        aria-labelledby="history-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="history-heading" className="text-lg font-semibold text-slate-900">
              Invoice History &amp; Audit Trail
            </h2>
            <p className="text-sm text-slate-600">
              Append-only record of processed supplier invoices. Select any row to inspect original vs final values.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor={statusFilterId}
                className="block text-xs font-semibold text-slate-700"
              >
                Status
              </label>
              <select
                id={statusFilterId}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="">All statuses</option>
                <option value="GREEN">GREEN</option>
                <option value="AMBER">AMBER</option>
                <option value="RED">RED</option>
              </select>
            </div>

            <div>
              <label
                htmlFor={decisionFilterId}
                className="block text-xs font-semibold text-slate-700"
              >
                Decision
              </label>
              <select
                id={decisionFilterId}
                value={decisionFilter}
                onChange={(e) => setDecisionFilter(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="">All decisions</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void loadList()}
              disabled={isLoading}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Refresh
            </button>

            <a
              href={exportUrl}
              className="inline-flex items-center rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Export Approved CSV
            </a>
          </div>
        </div>

        {listError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-400 bg-red-50 px-4 py-3 text-sm font-medium text-red-950"
          >
            {listError}
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          {isLoading ? (
            <p className="py-8 text-center text-sm text-slate-600">
              Loading invoice history…
            </p>
          ) : invoices.length === 0 && !listError ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 py-8 text-center text-sm text-slate-600">
              No invoice decisions recorded yet matching these filters.
            </p>
          ) : (
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-700">
                  <th scope="col" className="px-3 py-2.5">
                    Invoice Date
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Vendor
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Invoice #
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Total
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Decision
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Decided By
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    Audit
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invoices.map((inv) => {
                  const isSelected = selectedId === inv.id;
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => void loadDetail(inv.id)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                        isSelected ? "bg-blue-50/70" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-800">
                        {inv.invoice_date ?? "—"}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        {inv.vendor_name ?? "—"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-800">
                        {inv.invoice_number ?? "—"}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-slate-900">
                        {inv.total_pence !== null
                          ? formatMoney(inv.total_pence, inv.currency)
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <StatusPill status={inv.status} />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <DecisionPill decision={inv.decision} />
                      </td>
                      <td className="px-3 py-2.5 text-slate-800">
                        {inv.decided_by}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void loadDetail(inv.id);
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          {isSelected ? "Viewing" : "View audit"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Audit Detail Panel */}
      {selectedId && (
        <section
          aria-labelledby="audit-detail-heading"
          aria-live="polite"
          className="rounded-xl border border-slate-300 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h3 id="audit-detail-heading" className="text-base font-bold text-slate-900">
              Audit Detail
            </h3>
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetail(null);
                setDetailError(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Close detail
            </button>
          </div>

          {detailLoading && (
            <p className="py-6 text-sm text-slate-600">Loading audit record…</p>
          )}

          {detailError && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-400 bg-red-50 px-4 py-3 text-sm font-medium text-red-950"
            >
              {detailError}
            </div>
          )}

          {detail && !detailLoading && (
            <div className="mt-4 space-y-6">
              <dl className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold uppercase text-slate-600">
                    Record ID
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-slate-900">
                    {detail.id}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase text-slate-600">
                    Status &amp; Decision
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <StatusPill status={detail.status} />
                    <DecisionPill decision={detail.decision} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase text-slate-600">
                    Decided By &amp; At
                  </dt>
                  <dd className="mt-0.5 text-slate-900">
                    {detail.decided_by} ({detail.decided_at.slice(0, 19).replace("T", " ")}Z)
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase text-slate-600">
                    File Name &amp; Bank (last 4)
                  </dt>
                  <dd className="mt-0.5 text-slate-900">
                    {detail.file_name}
                    {detail.bank_account_last4
                      ? ` · Bank ****${detail.bank_account_last4}`
                      : ""}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-semibold uppercase text-slate-600">
                    File SHA-256 Hash (document bytes not stored)
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-slate-900">
                    {detail.file_hash}
                  </dd>
                </div>
                <div className="sm:col-span-3">
                  <dt className="text-xs font-semibold uppercase text-slate-600">
                    Decision Reason
                  </dt>
                  <dd className="mt-0.5 text-slate-900">
                    {detail.decision_reason ?? "—"}
                  </dd>
                </div>
                {detail.bank_override_approver && (
                  <div className="sm:col-span-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950">
                    <p className="font-bold">
                      Bank Change Override — Second Approver:{" "}
                      {detail.bank_override_approver}
                    </p>
                    <p className="mt-1">{detail.bank_override_note}</p>
                  </div>
                )}
              </dl>

              {/* Checks recorded */}
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Validation Checks Shown to Clerk ({detail.checks.length})
                </h4>
                {detail.checks.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-600">
                    All automated checks passed.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {detail.checks.map((c) => (
                      <li
                        key={`${c.id}:${c.field}`}
                        className={`rounded-lg border px-3 py-2 text-xs ${
                          c.severity === "error"
                            ? "border-red-300 bg-red-50 text-red-950"
                            : "border-amber-300 bg-amber-50 text-amber-950"
                        }`}
                      >
                        <span className="mr-1.5 font-bold uppercase">
                          [{c.severity}]
                        </span>
                        {c.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Original vs Final Values */}
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Original Extraction vs Final Values ({detail.edited_fields.length} edited)
                </h4>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Field
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Original Extraction
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Final Value
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Change
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {COMPARISON_FIELDS.map(({ key, label }) => {
                        const changed = editedFieldSet.has(key);
                        return (
                          <tr
                            key={key}
                            className={changed ? "bg-amber-50/70" : ""}
                          >
                            <th scope="row" className="px-3 py-2 font-semibold text-slate-900">
                              {label}
                            </th>
                            <td className="px-3 py-2 text-slate-700">
                              {formatCellValue(detail.original_extraction[key])}
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-950">
                              {formatCellValue(detail.final_values[key])}
                            </td>
                            <td className="px-3 py-2">
                              {changed ? (
                                <span className="inline-flex rounded border border-blue-300 bg-blue-100 px-1.5 py-0.5 text-[11px] font-semibold text-blue-900">
                                  Edited
                                </span>
                              ) : (
                                <span className="text-slate-500">Unchanged</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {detail.edited_fields.some((f) => f.field.startsWith("line_items")) && (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3">
                    <h5 className="text-xs font-semibold text-amber-950">
                      Line Item Edits
                    </h5>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-amber-950">
                      {detail.edited_fields
                        .filter((f) => f.field.startsWith("line_items"))
                        .map((f) => (
                          <li key={f.field}>
                            <strong>{f.label}</strong>:{" "}
                            {formatCellValue(f.originalValue)} →{" "}
                            <strong>{formatCellValue(f.editedValue)}</strong>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
