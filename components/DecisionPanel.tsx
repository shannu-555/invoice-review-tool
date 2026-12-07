"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  canOverrideBankChangeOnly,
  validateBankOverrideInput,
} from "@/lib/bank";
import type { FieldChange } from "@/lib/diff";
import type { InvoiceDecision, TriageStatus, ValidationCheck } from "@/lib/types";

export interface DecisionRecord {
  id: string;
  decision: InvoiceDecision;
  status: TriageStatus;
  reason: string;
  decidedBy: string;
  bankOverrideNote?: string | null;
  bankOverrideApprover?: string | null;
  editedFields: FieldChange[];
  decidedAt: string;
}

interface DecisionPanelProps {
  status: TriageStatus;
  checks: ValidationCheck[];
  changes: FieldChange[];
  decidedBy: string;
  onDecidedByChange: (value: string) => void;
  warningsAcknowledged: boolean;
  onWarningsAcknowledgedChange: (checked: boolean) => void;
  isSaving: boolean;
  saveError: string | null;
  decisionRecord: DecisionRecord | null;
  onApprove: (override?: {
    note: string;
    secondApprover: string;
  }) => Promise<void>;
  onReject: (reason: string) => Promise<void>;
  onStartNewInvoice: () => void;
}

export default function DecisionPanel({
  status,
  checks,
  changes,
  decidedBy,
  onDecidedByChange,
  warningsAcknowledged,
  onWarningsAcknowledgedChange,
  isSaving,
  saveError,
  decisionRecord,
  onApprove,
  onReject,
  onStartNewInvoice,
}: DecisionPanelProps) {
  const decidedById = useId();
  const decidedByErrorId = useId();
  const ackId = useId();
  const overrideNoteId = useId();
  const secondApproverId = useId();
  const overrideErrorId = useId();
  const rejectReasonId = useId();
  const rejectErrorId = useId();

  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [clerkError, setClerkError] = useState<string | null>(null);

  const [overrideNote, setOverrideNote] = useState("");
  const [secondApprover, setSecondApprover] = useState("");
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const allowBankOverride =
    status === "RED" && canOverrideBankChangeOnly(checks);

  const canStandardApprove =
    !isSaving &&
    (status === "GREEN" || (status === "AMBER" && warningsAcknowledged));

  const validateClerk = (): boolean => {
    if (decidedBy.trim().length < 2) {
      setClerkError(
        "Enter your name or initials (at least 2 characters) before saving.",
      );
      return false;
    }
    setClerkError(null);
    return true;
  };

  const handleApproveClick = async () => {
    if (!validateClerk()) return;
    await onApprove();
  };

  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clerkOk = validateClerk();
    const check = validateBankOverrideInput({
      note: overrideNote,
      secondApprover,
      decidedBy,
    });
    if (!check.ok) {
      setOverrideError(check.error);
      return;
    }
    setOverrideError(null);
    if (!clerkOk) return;
    await onApprove({
      note: overrideNote.trim(),
      secondApprover: secondApprover.trim(),
    });
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clerkOk = validateClerk();
    const trimmed = rejectReason.trim();
    if (trimmed.length < 5) {
      setRejectError(
        "Please enter a rejection reason of at least 5 characters.",
      );
      return;
    }
    setRejectError(null);
    if (!clerkOk) return;
    await onReject(trimmed);
  };

  if (decisionRecord) {
    const isApproved = decisionRecord.decision === "approved";
    return (
      <section
        aria-labelledby="decision-summary-heading"
        aria-live="polite"
        className={`rounded-xl border-2 p-5 shadow-xs ${
          isApproved
            ? "border-emerald-700 bg-emerald-50 text-emerald-950"
            : "border-slate-700 bg-slate-100 text-slate-950"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-block rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold uppercase text-white">
              Saved to audit log (append-only)
            </span>
            <h2 id="decision-summary-heading" className="mt-1.5 text-base font-bold">
              Decision Recorded: {isApproved ? "Approved" : "Rejected"}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/history?id=${encodeURIComponent(decisionRecord.id)}`}
              className="rounded-lg border border-slate-400 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
            >
              View audit record
            </Link>
            <button
              type="button"
              onClick={onStartNewInvoice}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Remove from queue
            </button>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-700">
              Validation Status
            </dt>
            <dd className="mt-0.5 font-bold">{decisionRecord.status}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-700">
              Decision &amp; Clerk
            </dt>
            <dd className="mt-0.5 font-bold">
              {decisionRecord.decision.toUpperCase()} by {decisionRecord.decidedBy}
            </dd>
          </div>
          {decisionRecord.bankOverrideApprover && (
            <div className="sm:col-span-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-bold">
                Bank Change Override — Second Approver:{" "}
                {decisionRecord.bankOverrideApprover}
              </p>
              <p className="mt-1">{decisionRecord.bankOverrideNote}</p>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase text-slate-700">
              Audit ID
            </dt>
            <dd className="mt-0.5 font-mono text-xs">{decisionRecord.id}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase text-slate-700">
              Reason / Notes
            </dt>
            <dd className="mt-0.5">{decisionRecord.reason}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase text-slate-700">
              Edited Fields ({decisionRecord.editedFields.length})
            </dt>
            {decisionRecord.editedFields.length === 0 ? (
              <dd className="mt-0.5 text-slate-700">
                None (accepted original extracted values)
              </dd>
            ) : (
              <dd className="mt-1">
                <ul className="list-disc space-y-1 pl-5 text-xs">
                  {decisionRecord.editedFields.map((f) => (
                    <li key={f.field}>
                      <span className="font-semibold">{f.label}</span>:{" "}
                      <span className="text-slate-700">
                        {f.originalValue === null ? "null" : String(f.originalValue)}
                      </span>{" "}
                      →{" "}
                      <span className="font-semibold">
                        {f.editedValue === null ? "null" : String(f.editedValue)}
                      </span>
                    </li>
                  ))}
                </ul>
              </dd>
            )}
          </div>
        </dl>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="decision-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <h2 id="decision-heading" className="text-base font-semibold text-slate-900">
        Clerk Decision &amp; Audit Sign-off
      </h2>

      {/* Decided by field */}
      <div className="mt-4">
        <label
          htmlFor={decidedById}
          className="block text-sm font-semibold text-slate-900"
        >
          Decided by (clerk name or initials)
        </label>
        <input
          id={decidedById}
          type="text"
          value={decidedBy}
          disabled={isSaving}
          aria-describedby={clerkError ? decidedByErrorId : undefined}
          aria-invalid={clerkError ? true : undefined}
          placeholder="e.g. Sarah Patel"
          onChange={(e) => {
            onDecidedByChange(e.target.value);
            if (clerkError && e.target.value.trim().length >= 2) {
              setClerkError(null);
            }
          }}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs"
        />
        {clerkError && (
          <p id={decidedByErrorId} role="alert" className="mt-1 text-xs font-semibold text-red-800">
            {clerkError}
          </p>
        )}
      </div>

      {saveError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-400 bg-red-50 px-4 py-3 text-sm font-medium text-red-950"
        >
          {saveError}
        </div>
      )}

      {/* Approve box */}
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
        {status === "AMBER" && (
          <div className="mb-3 flex items-start gap-2.5">
            <input
              id={ackId}
              type="checkbox"
              checked={warningsAcknowledged}
              disabled={isSaving}
              onChange={(e) => onWarningsAcknowledgedChange(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-400 text-slate-900"
            />
            <label htmlFor={ackId} className="text-sm font-medium text-slate-900">
              I have checked these warnings
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canStandardApprove}
            onClick={handleApproveClick}
            className="inline-flex items-center justify-center rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {isSaving ? "Saving…" : "Approve Invoice"}
          </button>

          {status === "RED" && !allowBankOverride && (
            <p className="text-xs font-medium text-red-800">
              Approve is disabled while errors remain (no override for non-invoices, duplicates, or arithmetic/date errors).
            </p>
          )}
          {status === "RED" && allowBankOverride && (
            <p className="text-xs font-medium text-red-800">
              Standard approval is disabled due to changed supplier bank details. Use verified override below or reject.
            </p>
          )}
          {status === "AMBER" && !warningsAcknowledged && (
            <p className="text-xs font-medium text-amber-900">
              Tick &ldquo;I have checked these warnings&rdquo; above to enable approval.
            </p>
          )}
          {status === "GREEN" && (
            <p className="text-xs text-slate-700">
              {changes.length > 0
                ? `${changes.length} edited field${changes.length === 1 ? "" : "s"} will be recorded in the audit trail.`
                : "Ready to approve and record in the audit trail."}
            </p>
          )}
        </div>
      </div>

      {/* Bank detail change override with phone verification + second approver */}
      {allowBankOverride && (
        <form
          onSubmit={handleOverrideSubmit}
          className="mt-4 rounded-lg border-2 border-amber-500 bg-amber-50/70 p-4"
        >
          <h3 className="text-sm font-bold text-amber-950">
            Override with verification (bank detail change only)
          </h3>
          <p className="mt-1 text-xs text-amber-900">
            Confirm by phone using a known supplier number from your vendor master before approving.
          </p>

          <div className="mt-3 space-y-3">
            <div>
              <label
                htmlFor={overrideNoteId}
                className="block text-xs font-semibold text-slate-900"
              >
                Verification note (minimum 20 characters)
              </label>
              <textarea
                id={overrideNoteId}
                rows={2}
                value={overrideNote}
                disabled={isSaving}
                aria-describedby={overrideError ? overrideErrorId : undefined}
                placeholder="Verified by phone with [name] on [known supplier phone] on [date]; confirmed new bank details."
                onChange={(e) => {
                  setOverrideNote(e.target.value);
                  if (overrideError) setOverrideError(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <span className="text-[11px] text-slate-600">
                {overrideNote.trim().length}/20 minimum characters
              </span>
            </div>

            <div>
              <label
                htmlFor={secondApproverId}
                className="block text-xs font-semibold text-slate-900"
              >
                Second approver (must be a different person)
              </label>
              <input
                id={secondApproverId}
                type="text"
                value={secondApprover}
                disabled={isSaving}
                aria-describedby={overrideError ? overrideErrorId : undefined}
                placeholder="e.g. Mark Evans (Finance Manager)"
                onChange={(e) => {
                  setSecondApprover(e.target.value);
                  if (overrideError) setOverrideError(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>

            {overrideError && (
              <p id={overrideErrorId} role="alert" className="text-xs font-semibold text-red-800">
                {overrideError}
              </p>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center justify-center rounded-lg bg-amber-800 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-900 disabled:opacity-50"
            >
              {isSaving ? "Saving…" : "Override with Verification & Approve"}
            </button>
          </div>
        </form>
      )}

      {/* Reject form */}
      <form
        onSubmit={handleRejectSubmit}
        className="mt-4 rounded-lg border border-slate-200 p-4"
      >
        <label
          htmlFor={rejectReasonId}
          className="block text-sm font-semibold text-slate-900"
        >
          Reject Invoice (reason required, minimum 5 characters)
        </label>
        <textarea
          id={rejectReasonId}
          rows={2}
          value={rejectReason}
          disabled={isSaving}
          aria-describedby={rejectError ? rejectErrorId : undefined}
          aria-invalid={rejectError ? true : undefined}
          placeholder="e.g. Duplicate submission or document is a quotation, not an invoice."
          onChange={(e) => {
            setRejectReason(e.target.value);
            if (rejectError && e.target.value.trim().length >= 5) {
              setRejectError(null);
            }
          }}
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs"
        />
        {rejectError && (
          <p id={rejectErrorId} role="alert" className="mt-1.5 text-xs font-semibold text-red-800">
            {rejectError}
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-600">
            {rejectReason.trim().length}/5 minimum characters
          </span>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center justify-center rounded-lg border border-red-800 bg-red-800 px-4 py-2 text-sm font-semibold text-white hover:bg-red-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? "Saving…" : "Reject Invoice"}
          </button>
        </div>
      </form>
    </section>
  );
}
