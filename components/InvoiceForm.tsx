"use client";

import { useEffect, useId, useState } from "react";
import { type FieldChange, isFieldChanged } from "@/lib/diff";
import type {
  ExtractedInvoice,
  ExtractedLineItem,
  FieldConfidence,
  FieldSourceText,
} from "@/lib/types";
import type { CheckSeverity, ValidationCheck } from "@/lib/validate";

interface InvoiceFormProps {
  original: ExtractedInvoice;
  edited: ExtractedInvoice;
  checks: ValidationCheck[];
  changes: FieldChange[];
  onChange: (next: ExtractedInvoice) => void;
}

type SourceFieldKey = keyof FieldSourceText;

function getFieldChecks(checks: ValidationCheck[], field: string): ValidationCheck[] {
  const order: Record<CheckSeverity, number> = { error: 0, warning: 1, info: 2 };
  return checks
    .filter((c) => c.field === field)
    .sort((a, b) => order[a.severity] - order[b.severity]);
}

function getSeverityBorderClass(fieldChecks: ValidationCheck[]): string {
  if (fieldChecks.some((c) => c.severity === "error")) {
    return "border-red-700 bg-red-50/40 text-slate-900";
  }
  if (fieldChecks.some((c) => c.severity === "warning")) {
    return "border-amber-700 bg-amber-50/40 text-slate-900";
  }
  return "border-slate-300 bg-white text-slate-900";
}

function FieldStatusIcon({ severity }: { severity: CheckSeverity }) {
  if (severity === "error") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className="mt-0.5 h-4 w-4 shrink-0 text-red-800"
      >
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="mt-0.5 h-4 w-4 shrink-0 text-amber-800"
    >
      <path
        fillRule="evenodd"
        d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

interface DecimalInputProps {
  id: string;
  value: number | null;
  onValueChange: (next: number | null) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
  className: string;
  placeholder?: string;
}

function DecimalInput({
  id,
  value,
  onValueChange,
  onFocus,
  onBlur,
  ariaLabel,
  ariaDescribedBy,
  ariaInvalid,
  className,
  placeholder,
}: DecimalInputProps) {
  const [draft, setDraft] = useState<string>(value === null ? "" : String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(value === null ? "" : String(value));
    }
  }, [value, isFocused]);

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid}
      onFocus={() => {
        setIsFocused(true);
        onFocus?.();
      }}
      onBlur={() => {
        setIsFocused(false);
        onBlur?.();
        const trimmed = draft.trim();
        if (trimmed === "") {
          onValueChange(null);
          setDraft("");
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          onValueChange(parsed);
          setDraft(String(parsed));
        } else {
          setDraft(value === null ? "" : String(value));
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const trimmed = raw.trim();
        if (trimmed === "") {
          onValueChange(null);
          return;
        }
        if (trimmed === "-" || trimmed === "." || trimmed === "-." || trimmed.endsWith(".")) {
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          onValueChange(parsed);
        }
      }}
      className={className}
    />
  );
}

interface FieldWrapperProps {
  id: string;
  label: string;
  fieldKey: SourceFieldKey;
  confidenceKey?: keyof FieldConfidence;
  original: ExtractedInvoice;
  checks: ValidationCheck[];
  changes: FieldChange[];
  focusedField: SourceFieldKey | null;
  onFocusField: (field: SourceFieldKey) => void;
  onBlurField: () => void;
  rawHint?: string | null;
  children: (props: {
    id: string;
    describedBy: string | undefined;
    invalid: boolean;
    borderClass: string;
    onFocus: () => void;
    onBlur: () => void;
  }) => React.ReactNode;
}

function FieldWrapper({
  id,
  label,
  fieldKey,
  confidenceKey,
  original,
  checks,
  changes,
  focusedField,
  onFocusField,
  onBlurField,
  rawHint,
  children,
}: FieldWrapperProps) {
  const reasonId = `${id}-reasons`;
  const confidenceId = `${id}-confidence`;
  const sourceId = `${id}-source`;
  const fieldChecks = getFieldChecks(checks, fieldKey);
  const hasError = fieldChecks.some((c) => c.severity === "error");
  const isEdited = isFieldChanged(changes, fieldKey);
  const isLowConfidence = confidenceKey
    ? original.confidence?.[confidenceKey] === "low"
    : false;
  const modelNote = confidenceKey ? original.notes?.[confidenceKey] : null;
  const sourceQuote = original.source_text?.[fieldKey];
  const showSourceTooltip =
    focusedField === fieldKey &&
    typeof sourceQuote === "string" &&
    sourceQuote.trim().length > 0;

  const describedByIds: string[] = [];
  if (fieldChecks.length > 0) describedByIds.push(reasonId);
  if (isLowConfidence) describedByIds.push(confidenceId);
  if (showSourceTooltip) describedByIds.push(sourceId);

  return (
    <div className="relative">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold text-slate-900">
          {label}
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          {isLowConfidence && (
            <span className="inline-flex items-center rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950">
              Low confidence
            </span>
          )}
          {isEdited && (
            <span className="inline-flex items-center rounded border border-blue-300 bg-blue-100 px-1.5 py-0.5 text-[11px] font-semibold text-blue-900">
              Edited by clerk
            </span>
          )}
        </div>
      </div>

      {children({
        id,
        describedBy: describedByIds.length > 0 ? describedByIds.join(" ") : undefined,
        invalid: hasError,
        borderClass: getSeverityBorderClass(fieldChecks),
        onFocus: () => onFocusField(fieldKey),
        onBlur: onBlurField,
      })}

      {showSourceTooltip && (
        <div
          id={sourceId}
          role="tooltip"
          className="mt-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-slate-50 shadow-sm"
        >
          <span className="font-semibold text-slate-300">
            Model-reported source text (unverified):{" "}
          </span>
          <span className="font-mono">&ldquo;{sourceQuote}&rdquo;</span>
        </div>
      )}

      {rawHint && (
        <p className="mt-1 text-xs text-slate-600">
          Printed on invoice: <span className="font-mono text-slate-800">{rawHint}</span>
        </p>
      )}

      {isLowConfidence && (
        <p id={confidenceId} className="mt-1 text-xs text-amber-950">
          Model note:{" "}
          {modelNote && modelNote.trim().length > 0
            ? modelNote
            : "Flagged as low confidence."}
        </p>
      )}

      {fieldChecks.length > 0 && (
        <ul id={reasonId} className="mt-1.5 space-y-1">
          {fieldChecks.map((check) => (
            <li
              key={check.id}
              className={`flex items-start gap-1.5 text-xs font-medium ${
                check.severity === "error" ? "text-red-800" : "text-amber-900"
              }`}
            >
              <FieldStatusIcon severity={check.severity} />
              <span>{check.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function InvoiceForm({
  original,
  edited,
  checks,
  changes,
  onChange,
}: InvoiceFormProps) {
  const baseId = useId();
  const [focusedField, setFocusedField] = useState<SourceFieldKey | null>(null);

  const updateTextField = (
    key:
      | "vendor_name"
      | "vendor_address"
      | "invoice_number"
      | "invoice_date"
      | "due_date"
      | "currency"
      | "po_number"
      | "bank_sort_code"
      | "bank_account_number",
    value: string,
  ) => {
    const nextValue = value === "" ? null : value;
    const next: ExtractedInvoice = {
      ...edited,
      [key]: nextValue,
    };
    if (key === "invoice_date") {
      next.invoice_date_raw = null;
    } else if (key === "due_date") {
      next.due_date_raw = null;
    }
    onChange(next);
  };

  const updateMoneyField = (
    key: "subtotal" | "tax_amount" | "total",
    value: number | null,
  ) => {
    onChange({
      ...edited,
      [key]: value,
    });
  };

  const updateLineItem = (index: number, patch: Partial<ExtractedLineItem>) => {
    const nextItems = edited.line_items.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item,
    );
    onChange({
      ...edited,
      line_items: nextItems,
    });
  };

  const addLineItem = () => {
    onChange({
      ...edited,
      line_items: [
        ...edited.line_items,
        { description: "", quantity: 1, unit_price: 0, line_total: 0 },
      ],
    });
  };

  const removeLineItem = (index: number) => {
    onChange({
      ...edited,
      line_items: edited.line_items.filter((_, idx) => idx !== index),
    });
  };

  const lineItemsLowConfidence = original.confidence?.line_items === "low";
  const lineItemsEdited = changes.some((c) => c.field.startsWith("line_items"));
  const lineItemsSectionChecks = getFieldChecks(checks, "line_items");

  return (
    <section
      aria-labelledby="invoice-fields-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="invoice-fields-heading" className="text-base font-semibold text-slate-900">
          Extracted Invoice Fields
        </h2>
        <span className="text-xs text-slate-600">
          {changes.length === 0
            ? "No clerk edits yet"
            : `${changes.length} field${changes.length === 1 ? "" : "s"} edited`}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FieldWrapper
            id={`${baseId}-vendor_name`}
            label="Vendor name"
            fieldKey="vendor_name"
            confidenceKey="vendor_name"
            original={original}
            checks={checks}
            changes={changes}
            focusedField={focusedField}
            onFocusField={setFocusedField}
            onBlurField={() => setFocusedField(null)}
          >
            {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
              <input
                id={id}
                type="text"
                value={edited.vendor_name ?? ""}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                onFocus={onFocus}
                onBlur={onBlur}
                onChange={(e) => updateTextField("vendor_name", e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
              />
            )}
          </FieldWrapper>
        </div>

        <div className="sm:col-span-2">
          <FieldWrapper
            id={`${baseId}-vendor_address`}
            label="Vendor address"
            fieldKey="vendor_address"
            confidenceKey="vendor_address"
            original={original}
            checks={checks}
            changes={changes}
            focusedField={focusedField}
            onFocusField={setFocusedField}
            onBlurField={() => setFocusedField(null)}
          >
            {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
              <textarea
                id={id}
                rows={2}
                value={edited.vendor_address ?? ""}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                onFocus={onFocus}
                onBlur={onBlur}
                onChange={(e) => updateTextField("vendor_address", e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
              />
            )}
          </FieldWrapper>
        </div>

        <FieldWrapper
          id={`${baseId}-invoice_number`}
          label="Invoice number"
          fieldKey="invoice_number"
          confidenceKey="invoice_number"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <input
              id={id}
              type="text"
              value={edited.invoice_number ?? ""}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onChange={(e) => updateTextField("invoice_number", e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-po_number`}
          label="PO number"
          fieldKey="po_number"
          confidenceKey="po_number"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <input
              id={id}
              type="text"
              value={edited.po_number ?? ""}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onChange={(e) => updateTextField("po_number", e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-invoice_date`}
          label="Invoice date (YYYY-MM-DD)"
          fieldKey="invoice_date"
          confidenceKey="invoice_date"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
          rawHint={original.invoice_date_raw}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <input
              id={id}
              type="text"
              placeholder="YYYY-MM-DD"
              value={edited.invoice_date ?? ""}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onChange={(e) => updateTextField("invoice_date", e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-due_date`}
          label="Due date (YYYY-MM-DD)"
          fieldKey="due_date"
          confidenceKey="due_date"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
          rawHint={original.due_date_raw}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <input
              id={id}
              type="text"
              placeholder="YYYY-MM-DD"
              value={edited.due_date ?? ""}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onChange={(e) => updateTextField("due_date", e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-currency`}
          label="Currency"
          fieldKey="currency"
          confidenceKey="currency"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <input
              id={id}
              type="text"
              placeholder="GBP"
              value={edited.currency ?? ""}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onChange={(e) => updateTextField("currency", e.target.value.toUpperCase())}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-subtotal`}
          label="Subtotal"
          fieldKey="subtotal"
          confidenceKey="subtotal"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <DecimalInput
              id={id}
              value={edited.subtotal}
              placeholder="0.00"
              ariaDescribedBy={describedBy}
              ariaInvalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onValueChange={(next) => updateMoneyField("subtotal", next)}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-tax_amount`}
          label="Tax / VAT amount"
          fieldKey="tax_amount"
          confidenceKey="tax_amount"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <DecimalInput
              id={id}
              value={edited.tax_amount}
              placeholder="0.00"
              ariaDescribedBy={describedBy}
              ariaInvalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onValueChange={(next) => updateMoneyField("tax_amount", next)}
              className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>

        <FieldWrapper
          id={`${baseId}-total`}
          label="Total"
          fieldKey="total"
          confidenceKey="total"
          original={original}
          checks={checks}
          changes={changes}
          focusedField={focusedField}
          onFocusField={setFocusedField}
          onBlurField={() => setFocusedField(null)}
        >
          {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
            <DecimalInput
              id={id}
              value={edited.total}
              placeholder="0.00"
              ariaDescribedBy={describedBy}
              ariaInvalid={invalid || undefined}
              onFocus={onFocus}
              onBlur={onBlur}
              onValueChange={(next) => updateMoneyField("total", next)}
              className={`w-full rounded-lg border px-3 py-2 text-sm font-semibold shadow-2xs ${borderClass}`}
            />
          )}
        </FieldWrapper>
      </div>

      {/* Bank details section */}
      <div className="mt-6 border-t border-slate-200 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Supplier Bank Details (Optional)
          </h3>
          <span className="text-xs text-slate-600">
            Stored only as a hash + last 4 digits
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldWrapper
            id={`${baseId}-bank_sort_code`}
            label="Sort code"
            fieldKey="bank_sort_code"
            original={original}
            checks={checks}
            changes={changes}
            focusedField={focusedField}
            onFocusField={setFocusedField}
            onBlurField={() => setFocusedField(null)}
          >
            {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
              <input
                id={id}
                type="text"
                placeholder="e.g. 20-45-67"
                value={edited.bank_sort_code ?? ""}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                onFocus={onFocus}
                onBlur={onBlur}
                onChange={(e) => updateTextField("bank_sort_code", e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
              />
            )}
          </FieldWrapper>

          <FieldWrapper
            id={`${baseId}-bank_account_number`}
            label="Account number"
            fieldKey="bank_account_number"
            original={original}
            checks={checks}
            changes={changes}
            focusedField={focusedField}
            onFocusField={setFocusedField}
            onBlurField={() => setFocusedField(null)}
          >
            {({ id, describedBy, invalid, borderClass, onFocus, onBlur }) => (
              <input
                id={id}
                type="text"
                placeholder="e.g. 12345678"
                value={edited.bank_account_number ?? ""}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                onFocus={onFocus}
                onBlur={onBlur}
                onChange={(e) =>
                  updateTextField("bank_account_number", e.target.value)
                }
                className={`w-full rounded-lg border px-3 py-2 text-sm shadow-2xs ${borderClass}`}
              />
            )}
          </FieldWrapper>
        </div>
      </div>

      {/* Line items table */}
      <div className="mt-6 border-t border-slate-200 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Line Items</h3>
            {lineItemsLowConfidence && (
              <span className="inline-flex items-center rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950">
                Low confidence
              </span>
            )}
            {lineItemsEdited && (
              <span className="inline-flex items-center rounded border border-blue-300 bg-blue-100 px-1.5 py-0.5 text-[11px] font-semibold text-blue-900">
                Edited by clerk
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={addLineItem}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            + Add row
          </button>
        </div>

        {lineItemsLowConfidence && (
          <p className="mt-1 text-xs text-amber-950">
            Model note: {original.notes?.line_items ?? "Flagged as low confidence."}
          </p>
        )}

        {lineItemsSectionChecks.length > 0 && (
          <ul className="mt-2 space-y-1">
            {lineItemsSectionChecks.map((c) => (
              <li key={c.id} className="text-xs font-medium text-amber-900">
                {c.message}
              </li>
            ))}
          </ul>
        )}

        {edited.line_items.length === 0 ? (
          <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-600">
            No line items extracted. Click &ldquo;+ Add row&rdquo; to add one manually.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Description
                  </th>
                  <th scope="col" className="w-20 px-2 py-2 font-semibold">
                    Qty
                  </th>
                  <th scope="col" className="w-28 px-2 py-2 font-semibold">
                    Unit price
                  </th>
                  <th scope="col" className="w-28 px-2 py-2 font-semibold">
                    Line total
                  </th>
                  <th scope="col" className="w-20 px-2 py-2 text-right font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {edited.line_items.map((item, idx) => {
                  const rowKey = `line_items[${idx}]`;
                  const rowChecks = getFieldChecks(checks, rowKey);
                  const rowReasonId = `${baseId}-row-${idx}-reasons`;
                  const rowBorder = getSeverityBorderClass(rowChecks);
                  const rowEdited = changes.some(
                    (c) => c.field === rowKey || c.field.startsWith(`${rowKey}.`),
                  );

                  return (
                    <tr
                      key={idx}
                      className={
                        rowChecks.some((c) => c.severity === "error")
                          ? "bg-red-50/40"
                          : rowChecks.some((c) => c.severity === "warning")
                            ? "bg-amber-50/40"
                            : ""
                      }
                    >
                      <td className="px-2 py-2 align-top">
                        <input
                          id={`${baseId}-row-${idx}-desc`}
                          type="text"
                          aria-label={`Line ${idx + 1} description`}
                          aria-describedby={rowChecks.length > 0 ? rowReasonId : undefined}
                          value={item.description ?? ""}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              description: e.target.value === "" ? null : e.target.value,
                            })
                          }
                          className={`w-full rounded border px-2 py-1.5 text-xs ${rowBorder}`}
                        />
                        {rowEdited && (
                          <span className="mt-1 inline-block rounded border border-blue-300 bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-900">
                            Edited by clerk
                          </span>
                        )}
                        {rowChecks.length > 0 && (
                          <ul id={rowReasonId} className="mt-1 space-y-0.5">
                            {rowChecks.map((rc) => (
                              <li
                                key={rc.id}
                                className={`flex items-start gap-1 text-[11px] font-medium ${
                                  rc.severity === "error" ? "text-red-800" : "text-amber-900"
                                }`}
                              >
                                <FieldStatusIcon severity={rc.severity} />
                                <span>{rc.message}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-2 py-2 align-top">
                        <DecimalInput
                          id={`${baseId}-row-${idx}-qty`}
                          ariaLabel={`Line ${idx + 1} quantity`}
                          ariaDescribedBy={rowChecks.length > 0 ? rowReasonId : undefined}
                          value={item.quantity}
                          onValueChange={(next) => updateLineItem(idx, { quantity: next })}
                          className={`w-full rounded border px-2 py-1.5 text-xs ${rowBorder}`}
                        />
                      </td>
                      <td className="px-2 py-2 align-top">
                        <DecimalInput
                          id={`${baseId}-row-${idx}-unit`}
                          ariaLabel={`Line ${idx + 1} unit price`}
                          ariaDescribedBy={rowChecks.length > 0 ? rowReasonId : undefined}
                          value={item.unit_price}
                          onValueChange={(next) => updateLineItem(idx, { unit_price: next })}
                          className={`w-full rounded border px-2 py-1.5 text-xs ${rowBorder}`}
                        />
                      </td>
                      <td className="px-2 py-2 align-top">
                        <DecimalInput
                          id={`${baseId}-row-${idx}-total`}
                          ariaLabel={`Line ${idx + 1} total`}
                          ariaDescribedBy={rowChecks.length > 0 ? rowReasonId : undefined}
                          value={item.line_total}
                          onValueChange={(next) => updateLineItem(idx, { line_total: next })}
                          className={`w-full rounded border px-2 py-1.5 text-xs font-medium ${rowBorder}`}
                        />
                      </td>
                      <td className="px-2 py-2 text-right align-top">
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          aria-label={`Remove line item ${idx + 1}`}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-900"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
