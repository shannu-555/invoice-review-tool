"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import DecisionPanel, { type DecisionRecord } from "@/components/DecisionPanel";
import InvoiceForm from "@/components/InvoiceForm";
import StatusBanner from "@/components/StatusBanner";
import {
  ALLOWED_FILE_ACCEPT,
  isAllowedMimeType,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/constants";
import { diffInvoice } from "@/lib/diff";
import { formatMoney, toPence } from "@/lib/money";
import { normaliseVendor } from "@/lib/normalise";
import type {
  ExistingInvoiceRecord,
  ExtractApiResponse,
  ExtractedInvoice,
  TriageStatus,
  ValidationCheck,
} from "@/lib/types";
import { validateInvoice, type ValidationResult } from "@/lib/validate";

const MAX_CONCURRENCY = 3;

type QueueItemState =
  | "queued"
  | "uploading"
  | "reading"
  | "checking"
  | "ready"
  | "failed"
  | "cancelled";

interface QueueItem {
  id: string;
  file: File;
  previewUrl: string;
  queueState: QueueItemState;
  uploadPercent: number;
  errorMessage: string | null;
  extractMeta: ExtractApiResponse["meta"] | null;
  originalExtraction: ExtractedInvoice | null;
  editedExtraction: ExtractedInvoice | null;
  secondOpinionChecks: ValidationCheck[];
  existingCandidates: ExistingInvoiceRecord[];
  bankDetailsHash: string | null;
  bankAccountLast4: string | null;
  duplicateCheckSkipped: boolean;
  dbStatusBanner: string | null;
  validation: ValidationResult | null;
  warningsAcknowledged: boolean;
  decisionRecord: DecisionRecord | null;
  saveError: string | null;
  lastQueriedKey: string | null;
}

const PROGRESS_STEPS: ReadonlyArray<{
  key: "uploading" | "reading" | "checking";
  label: string;
}> = [
  { key: "uploading", label: "Uploading" },
  { key: "reading", label: "Reading document" },
  { key: "checking", label: "Checking totals and duplicates" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeQueueId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function QueueStatusBadge({ item }: { item: QueueItem }) {
  if (item.queueState === "queued") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
        Queued
      </span>
    );
  }
  if (
    item.queueState === "uploading" ||
    item.queueState === "reading" ||
    item.queueState === "checking"
  ) {
    const label =
      item.queueState === "uploading"
        ? `Processing: Uploading (${item.uploadPercent}%)`
        : item.queueState === "reading"
          ? "Processing: Reading"
          : "Processing: Checking";
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-300 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-900">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-blue-700 border-t-transparent"
        />
        {label}
      </span>
    );
  }
  if (item.queueState === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-400 bg-red-50 px-2.5 py-0.5 text-xs font-bold text-red-900">
        Failed
      </span>
    );
  }
  if (item.queueState === "cancelled") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
        Cancelled
      </span>
    );
  }

  const status: TriageStatus = item.validation?.status ?? "AMBER";
  const pillStyle =
    status === "GREEN"
      ? "border-emerald-700 bg-emerald-50 text-emerald-950"
      : status === "AMBER"
        ? "border-amber-700 bg-amber-50 text-amber-950"
        : "border-red-700 bg-red-50 text-red-950";
  const dotStyle =
    status === "GREEN"
      ? "bg-emerald-700"
      : status === "AMBER"
        ? "bg-amber-700"
        : "bg-red-700";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${pillStyle}`}
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotStyle}`} />
      {status}
      {item.decisionRecord ? ` · ${item.decisionRecord.decision.toUpperCase()}` : ""}
    </span>
  );
}

export default function InvoiceReviewWorkspace() {
  const inputId = useId();
  const helpTextId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortsRef = useRef<Map<string, () => void>>(new Map());
  const batchCancelledRef = useRef(false);
  const queueRef = useRef<QueueItem[]>([]);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [uploadAlert, setUploadAlert] = useState<string | null>(null);

  const [decidedBy, setDecidedBy] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  // Revoke all object URLs on unmount
  useEffect(() => {
    const abortsMap = activeAbortsRef.current;
    return () => {
      abortsMap.forEach((abortFn) => abortFn());
      abortsMap.clear();
      queueRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const selectedItem = useMemo(
    () => queue.find((item) => item.id === selectedId) ?? null,
    [queue, selectedId],
  );

  const updateItem = useCallback(
    (id: string, updater: (prev: QueueItem) => QueueItem) => {
      setQueue((prev) => prev.map((it) => (it.id === id ? updater(it) : it)));
    },
    [],
  );

  const fetchDuplicateCandidates = useCallback(
    async (
      fileHash: string,
      vendorName: string | null,
      bankSortCode: string | null | undefined,
      bankAccountNumber: string | null | undefined,
      signal?: AbortSignal,
    ) => {
      try {
        const res = await fetch("/api/duplicates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileHash,
            vendorName,
            bankSortCode: bankSortCode ?? null,
            bankAccountNumber: bankAccountNumber ?? null,
          }),
          signal,
        });

        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          const msg =
            typeof payload?.error === "string"
              ? payload.error
              : "Database is unavailable; duplicate checking was skipped.";
          return {
            candidates: [] as ExistingInvoiceRecord[],
            bankDetailsHash: null as string | null,
            bankAccountLast4: null as string | null,
            skipped: true,
            banner: msg,
          };
        }

        const candidates = Array.isArray(payload?.candidates)
          ? (payload.candidates as ExistingInvoiceRecord[])
          : [];
        return {
          candidates,
          bankDetailsHash:
            typeof payload?.bankDetailsHash === "string"
              ? payload.bankDetailsHash
              : null,
          bankAccountLast4:
            typeof payload?.bankAccountLast4 === "string"
              ? payload.bankAccountLast4
              : null,
          skipped: false,
          banner: null as string | null,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        return {
          candidates: [] as ExistingInvoiceRecord[],
          bankDetailsHash: null as string | null,
          bankAccountLast4: null as string | null,
          skipped: true,
          banner:
            "Could not reach the database for duplicate checking. Review can continue, but duplicate detection was skipped.",
        };
      }
    },
    [],
  );

  // Debounced live re-validation when the selected item is edited
  const selectedEditedJson = useMemo(
    () =>
      selectedItem?.editedExtraction
        ? JSON.stringify(selectedItem.editedExtraction)
        : null,
    [selectedItem?.editedExtraction],
  );

  useEffect(() => {
    if (!selectedItem || !selectedItem.editedExtraction || selectedItem.queueState !== "ready") {
      return;
    }
    const targetId = selectedItem.id;
    const timer = setTimeout(() => {
      setQueue((prev) =>
        prev.map((it) => {
          if (it.id !== targetId || !it.editedExtraction) return it;
          const nextValidation = validateInvoice(it.editedExtraction, {
            today: new Date(),
            fileHash: it.extractMeta?.fileHash,
            existingInvoices: it.existingCandidates,
            duplicateCheckSkipped: it.duplicateCheckSkipped,
            secondOpinionChecks: it.secondOpinionChecks,
            bankDetailsHash: it.bankDetailsHash,
            bankAccountLast4: it.bankAccountLast4,
          });
          return { ...it, validation: nextValidation };
        }),
      );
    }, 150);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedEditedJson]);

  // Re-query duplicate candidates + server-peppered bank hash if vendor or bank details change
  const selectedLookupKey = useMemo(() => {
    if (!selectedItem?.editedExtraction) return null;
    return [
      normaliseVendor(selectedItem.editedExtraction.vendor_name),
      selectedItem.editedExtraction.bank_sort_code ?? "",
      selectedItem.editedExtraction.bank_account_number ?? "",
    ].join("|");
  }, [
    selectedItem?.editedExtraction,
  ]);

  useEffect(() => {
    if (
      !selectedItem ||
      selectedItem.queueState !== "ready" ||
      !selectedItem.editedExtraction ||
      !selectedItem.extractMeta?.fileHash
    ) {
      return;
    }
    if (selectedItem.lastQueriedKey === null) return;
    if (selectedLookupKey === selectedItem.lastQueriedKey) return;

    const itemId = selectedItem.id;
    const fileHash = selectedItem.extractMeta.fileHash;
    const vendorName = selectedItem.editedExtraction.vendor_name;
    const sortCode = selectedItem.editedExtraction.bank_sort_code;
    const acctNum = selectedItem.editedExtraction.bank_account_number;
    const nextKey = selectedLookupKey;

    const timer = setTimeout(() => {
      void (async () => {
        const res = await fetchDuplicateCandidates(
          fileHash,
          vendorName,
          sortCode,
          acctNum,
        );
        updateItem(itemId, (it) => {
          if (!it.editedExtraction) return it;
          const nextVal = validateInvoice(it.editedExtraction, {
            today: new Date(),
            fileHash,
            existingInvoices: res.candidates,
            duplicateCheckSkipped: res.skipped,
            secondOpinionChecks: it.secondOpinionChecks,
            bankDetailsHash: res.bankDetailsHash,
            bankAccountLast4: res.bankAccountLast4,
          });
          return {
            ...it,
            lastQueriedKey: nextKey,
            existingCandidates: res.candidates,
            bankDetailsHash: res.bankDetailsHash,
            bankAccountLast4: res.bankAccountLast4,
            duplicateCheckSkipped: res.skipped,
            dbStatusBanner: res.banner,
            validation: nextVal,
          };
        });
      })();
    }, 250);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedLookupKey]);

  const addFilesToQueue = useCallback((files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (incoming.length === 0) return;

    const errors: string[] = [];
    const added: QueueItem[] = [];

    for (const file of incoming) {
      if (!isAllowedMimeType(file.type.toLowerCase())) {
        errors.push(`${file.name}: unsupported type (PDF, PNG, or JPG only).`);
        continue;
      }
      if (file.size === 0) {
        errors.push(`${file.name}: file is empty.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(
          `${file.name}: too large (${formatBytes(file.size)}, max 4 MB).`,
        );
        continue;
      }

      added.push({
        id: makeQueueId(),
        file,
        previewUrl: URL.createObjectURL(file),
        queueState: "queued",
        uploadPercent: 0,
        errorMessage: null,
        extractMeta: null,
        originalExtraction: null,
        editedExtraction: null,
        secondOpinionChecks: [],
        existingCandidates: [],
        bankDetailsHash: null,
        bankAccountLast4: null,
        duplicateCheckSkipped: false,
        dbStatusBanner: null,
        validation: null,
        warningsAcknowledged: false,
        decisionRecord: null,
        saveError: null,
        lastQueriedKey: null,
      });
    }

    setUploadAlert(errors.length > 0 ? errors.join(" ") : null);

    if (added.length > 0) {
      setQueue((prev) => [...prev, ...added]);
      setSelectedId((prevSelected) => prevSelected ?? added[0].id);
    }
  }, []);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      addFilesToQueue(event.target.files);
      event.target.value = "";
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (event.dataTransfer.files) {
      addFilesToQueue(event.dataTransfer.files);
    }
  };

  const uploadAndExtractFile = (
    itemId: string,
    file: File,
  ): {
    promise: Promise<{ ok: boolean; status: number; payload: unknown }>;
    abort: () => void;
  } => {
    const xhr = new XMLHttpRequest();
    let aborted = false;

    const promise = new Promise<{ ok: boolean; status: number; payload: unknown }>(
      (resolve, reject) => {
        xhr.open("POST", "/api/extract");
        xhr.timeout = 65_000;

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0 && !aborted) {
            const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
            updateItem(itemId, (it) => ({ ...it, uploadPercent: pct }));
          }
        };

        xhr.upload.onloadend = () => {
          if (!aborted) {
            updateItem(itemId, (it) => ({
              ...it,
              uploadPercent: 100,
              queueState: it.queueState === "uploading" ? "reading" : it.queueState,
            }));
          }
        };

        xhr.onload = () => {
          let payload: unknown = null;
          try {
            payload = JSON.parse(xhr.responseText);
          } catch {
            payload = null;
          }
          resolve({
            ok: xhr.status >= 200 && xhr.status < 300,
            status: xhr.status,
            payload,
          });
        };

        xhr.onerror = () => reject(new Error("NETWORK_ERROR"));
        xhr.ontimeout = () => reject(new Error("CLIENT_TIMEOUT"));
        xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));

        const formData = new FormData();
        formData.append("file", file);
        xhr.send(formData);
      },
    );

    return {
      promise,
      abort: () => {
        aborted = true;
        xhr.abort();
      },
    };
  };

  const processSingleItem = async (item: QueueItem) => {
    if (batchCancelledRef.current) return;

    updateItem(item.id, (it) => ({
      ...it,
      queueState: "uploading",
      uploadPercent: 0,
      errorMessage: null,
      saveError: null,
      decisionRecord: null,
      warningsAcknowledged: false,
    }));

    const dupAbort = new AbortController();
    const { promise: extractPromise, abort: abortXhr } = uploadAndExtractFile(
      item.id,
      item.file,
    );

    activeAbortsRef.current.set(item.id, () => {
      abortXhr();
      dupAbort.abort();
    });

    try {
      const { ok, status, payload } = await extractPromise;
      const typedPayload = payload as { error?: unknown } | null;

      if (!ok) {
        const msg =
          typeof typedPayload?.error === "string"
            ? typedPayload.error
            : status === 429
              ? "Rate limit or Gemini quota exceeded. Please wait and try again."
              : status === 504
                ? "Extraction timed out waiting for Gemini."
                : status === 413 || status === 415 || status === 400
                  ? "Invalid invoice file. Upload a PDF, PNG, or JPG under 4 MB."
                  : `Extraction failed (HTTP ${status}).`;

        updateItem(item.id, (it) => ({
          ...it,
          queueState: "failed",
          errorMessage: msg,
        }));
        return;
      }

      const data = payload as ExtractApiResponse;
      const immutableOriginal = structuredClone(data.extraction);
      const editableCopy = structuredClone(data.extraction);
      const secondOpinionChecks = Array.isArray(data.secondOpinionChecks)
        ? data.secondOpinionChecks
        : [];

      updateItem(item.id, (it) => ({
        ...it,
        queueState: "checking",
      }));

      const dupRes = await fetchDuplicateCandidates(
        data.meta.fileHash,
        editableCopy.vendor_name,
        editableCopy.bank_sort_code,
        editableCopy.bank_account_number,
        dupAbort.signal,
      );

      const validationResult = validateInvoice(editableCopy, {
        today: new Date(),
        fileHash: data.meta.fileHash,
        existingInvoices: dupRes.candidates,
        duplicateCheckSkipped: dupRes.skipped,
        secondOpinionChecks,
        bankDetailsHash: dupRes.bankDetailsHash,
        bankAccountLast4: dupRes.bankAccountLast4,
      });

      const lookupKey = [
        normaliseVendor(editableCopy.vendor_name),
        editableCopy.bank_sort_code ?? "",
        editableCopy.bank_account_number ?? "",
      ].join("|");

      updateItem(item.id, (it) => ({
        ...it,
        queueState: "ready",
        extractMeta: data.meta,
        originalExtraction: immutableOriginal,
        editedExtraction: editableCopy,
        secondOpinionChecks,
        existingCandidates: dupRes.candidates,
        bankDetailsHash: dupRes.bankDetailsHash,
        bankAccountLast4: dupRes.bankAccountLast4,
        duplicateCheckSkipped: dupRes.skipped,
        dbStatusBanner: dupRes.banner,
        validation: validationResult,
        lastQueriedKey: lookupKey,
      }));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        updateItem(item.id, (it) => ({
          ...it,
          queueState: "cancelled",
          errorMessage: null,
        }));
        return;
      }
      const msg =
        err instanceof Error && err.message === "CLIENT_TIMEOUT"
          ? "Request timed out waiting for extraction."
          : "Network error while uploading the invoice.";
      updateItem(item.id, (it) => ({
        ...it,
        queueState: "failed",
        errorMessage: msg,
      }));
    } finally {
      activeAbortsRef.current.delete(item.id);
    }
  };

  const handleProcessQueue = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isBatchRunning) return;

    const pending = queue.filter(
      (it) =>
        it.queueState === "queued" ||
        it.queueState === "failed" ||
        it.queueState === "cancelled",
    );
    if (pending.length === 0) return;

    batchCancelledRef.current = false;
    setIsBatchRunning(true);
    setUploadAlert(null);

    let cursor = 0;
    const worker = async () => {
      while (!batchCancelledRef.current) {
        const nextIdx = cursor;
        cursor += 1;
        if (nextIdx >= pending.length) break;
        await processSingleItem(pending[nextIdx]);
      }
    };

    const workerCount = Math.min(MAX_CONCURRENCY, pending.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    setIsBatchRunning(false);
  };

  const handleCancelBatch = () => {
    batchCancelledRef.current = true;
    activeAbortsRef.current.forEach((abortFn) => abortFn());
    activeAbortsRef.current.clear();
    setQueue((prev) =>
      prev.map((it) =>
        it.queueState === "queued" ||
        it.queueState === "uploading" ||
        it.queueState === "reading" ||
        it.queueState === "checking"
          ? { ...it, queueState: "cancelled", uploadPercent: 0 }
          : it,
      ),
    );
    setIsBatchRunning(false);
  };

  const handleRemoveItem = (id: string) => {
    activeAbortsRef.current.get(id)?.();
    activeAbortsRef.current.delete(id);

    setQueue((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const next = prev.filter((it) => it.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    handleCancelBatch();
    queue.forEach((it) => URL.revokeObjectURL(it.previewUrl));
    setQueue([]);
    setSelectedId(null);
    setUploadAlert(null);
    setCopied(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const selectedChanges = useMemo(() => {
    if (!selectedItem?.originalExtraction || !selectedItem?.editedExtraction) {
      return [];
    }
    return diffInvoice(selectedItem.originalExtraction, selectedItem.editedExtraction);
  }, [selectedItem]);

  const handleSelectRow = (item: QueueItem) => {
    setSelectedId(item.id);
    setCopied(false);

    // Refresh duplicate candidates when opening a ready item in case an earlier item in the batch was just saved
    if (
      item.queueState === "ready" &&
      item.editedExtraction &&
      item.extractMeta?.fileHash &&
      !item.decisionRecord
    ) {
      const fileHash = item.extractMeta.fileHash;
      const vendorName = item.editedExtraction.vendor_name;
      const sortCode = item.editedExtraction.bank_sort_code;
      const acctNum = item.editedExtraction.bank_account_number;
      void (async () => {
        const res = await fetchDuplicateCandidates(
          fileHash,
          vendorName,
          sortCode,
          acctNum,
        );
        updateItem(item.id, (it) => {
          if (!it.editedExtraction) return it;
          const nextVal = validateInvoice(it.editedExtraction, {
            today: new Date(),
            fileHash,
            existingInvoices: res.candidates,
            duplicateCheckSkipped: res.skipped,
            secondOpinionChecks: it.secondOpinionChecks,
            bankDetailsHash: res.bankDetailsHash,
            bankAccountLast4: res.bankAccountLast4,
          });
          return {
            ...it,
            existingCandidates: res.candidates,
            bankDetailsHash: res.bankDetailsHash,
            bankAccountLast4: res.bankAccountLast4,
            duplicateCheckSkipped: res.skipped,
            dbStatusBanner: res.banner,
            validation: nextVal,
          };
        });
      })();
    }
  };

  const handleEditedChange = (next: ExtractedInvoice) => {
    if (!selectedItem) return;
    updateItem(selectedItem.id, (it) => ({
      ...it,
      editedExtraction: next,
      saveError: null,
      warningsAcknowledged: false,
    }));
  };

  const submitDecision = async (
    decision: "approved" | "rejected",
    reason: string,
    override?: { note: string; secondApprover: string },
  ) => {
    if (
      !selectedItem ||
      !selectedItem.originalExtraction ||
      !selectedItem.editedExtraction ||
      !selectedItem.extractMeta ||
      !selectedItem.validation
    ) {
      return;
    }

    const itemId = selectedItem.id;
    setIsSaving(true);
    updateItem(itemId, (it) => ({ ...it, saveError: null }));

    try {
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileHash: selectedItem.extractMeta.fileHash,
          fileName: selectedItem.file.name,
          decision,
          decidedBy: decidedBy.trim(),
          decisionReason: reason,
          warningsAcknowledged: selectedItem.warningsAcknowledged,
          bankOverrideNote: override?.note ?? "",
          bankOverrideApprover: override?.secondApprover ?? "",
          secondOpinionChecks: selectedItem.secondOpinionChecks,
          originalExtraction: selectedItem.originalExtraction,
          finalValues: selectedItem.editedExtraction,
        }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        updateItem(itemId, (it) => ({
          ...it,
          validation:
            response.status === 409 && payload?.validation
              ? (payload.validation as ValidationResult)
              : it.validation,
          existingCandidates:
            response.status === 409 && Array.isArray(payload?.candidates)
              ? (payload.candidates as ExistingInvoiceRecord[])
              : it.existingCandidates,
          saveError:
            typeof payload?.error === "string"
              ? payload.error
              : `Failed to save decision (HTTP ${response.status}).`,
        }));
        return;
      }

      const saved = payload.invoice as {
        id: string;
        status: TriageStatus;
        decision: "approved" | "rejected";
        decision_reason: string | null;
        decided_by: string;
        decided_at: string;
        bank_override_note?: string | null;
        bank_override_approver?: string | null;
      };

      updateItem(itemId, (it) => ({
        ...it,
        decisionRecord: {
          id: saved.id,
          decision: saved.decision,
          status: saved.status,
          reason: saved.decision_reason ?? reason,
          decidedBy: saved.decided_by,
          bankOverrideNote: saved.bank_override_note ?? null,
          bankOverrideApprover: saved.bank_override_approver ?? null,
          editedFields: selectedChanges,
          decidedAt: saved.decided_at,
        },
      }));
    } catch {
      updateItem(itemId, (it) => ({
        ...it,
        saveError:
          "Network error while saving to the database. Your edits are still preserved.",
      }));
    } finally {
      setIsSaving(false);
    }
  };

  const handleApprove = async (override?: {
    note: string;
    secondApprover: string;
  }) => {
    if (!selectedItem?.validation) return;
    if (selectedItem.validation.status === "RED" && !override) return;
    if (
      selectedItem.validation.status === "AMBER" &&
      !selectedItem.warningsAcknowledged
    ) {
      return;
    }

    const reason = override
      ? `Bank change override verified: ${override.note}`
      : selectedItem.validation.status === "AMBER"
        ? "Clerk confirmed: I have checked these warnings."
        : "All automated validation checks passed.";

    await submitDecision("approved", reason, override);
  };

  const handleReject = async (reason: string) => {
    await submitDecision("rejected", reason);
  };

  const handleCopyJson = async () => {
    if (!selectedItem?.originalExtraction) return;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(selectedItem.originalExtraction, null, 2),
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setUploadAlert("Could not copy JSON to clipboard.");
    }
  };

  const pendingCount = queue.filter(
    (it) =>
      it.queueState === "queued" ||
      it.queueState === "failed" ||
      it.queueState === "cancelled",
  ).length;

  const activeStepIndex =
    selectedItem &&
    (selectedItem.queueState === "uploading" ||
      selectedItem.queueState === "reading" ||
      selectedItem.queueState === "checking")
      ? PROGRESS_STEPS.findIndex((s) => s.key === selectedItem.queueState)
      : -1;

  return (
    <div className="space-y-6">
      {/* Multi-file upload & queue controls */}
      <section
        aria-labelledby="upload-section-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="upload-section-heading" className="text-base font-semibold text-slate-900">
              Upload Invoices to Review Queue
            </h2>
            <p id={helpTextId} className="text-sm text-slate-600">
              Select one or multiple supplier invoices (PDF, PNG, or JPG, up to 4 MB each). Up to 3 process concurrently.
            </p>
          </div>
          {queue.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              disabled={isSaving}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Clear queue ({queue.length})
            </button>
          )}
        </div>

        <form onSubmit={handleProcessQueue} className="mt-4 space-y-4">
          <div
            role="button"
            tabIndex={0}
            aria-label="Choose or drop one or more invoice files"
            aria-describedby={helpTextId}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-6 text-center transition-colors ${
              isDragging
                ? "border-blue-700 bg-blue-50"
                : "border-slate-300 bg-slate-50 hover:border-slate-400 hover:bg-slate-100"
            }`}
          >
            <input
              ref={fileInputRef}
              id={inputId}
              type="file"
              multiple
              accept={ALLOWED_FILE_ACCEPT}
              onChange={handleFileChange}
              className="sr-only"
            />
            <label
              htmlFor={inputId}
              onClick={(e) => e.stopPropagation()}
              className="cursor-pointer text-sm font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-900"
            >
              Select invoice files
            </label>
            <p className="mt-1 text-sm text-slate-700">
              or drag and drop multiple PDF, PNG, or JPG files here
            </p>
          </div>

          {uploadAlert && (
            <div
              role="alert"
              className="rounded-lg border border-red-400 bg-red-50 px-4 py-3 text-sm font-medium text-red-950"
            >
              {uploadAlert}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={pendingCount === 0 || isBatchRunning || isSaving}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700"
            >
              {isBatchRunning ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                  />
                  Processing Queue…
                </>
              ) : pendingCount > 1 ? (
                `Extract & Validate Queue (${pendingCount})`
              ) : (
                "Extract & Validate Invoice"
              )}
            </button>

            {isBatchRunning && (
              <button
                type="button"
                onClick={handleCancelBatch}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
              >
                Cancel
              </button>
            )}

            <span aria-live="polite" className="text-sm text-slate-700">
              {isBatchRunning
                ? "Processing invoices (up to 3 concurrently)…"
                : queue.length > 0
                  ? `${queue.filter((q) => q.queueState === "ready").length} of ${queue.length} ready for review`
                  : ""}
            </span>
          </div>
        </form>
      </section>

      {/* Queue Table */}
      {queue.length > 0 && (
        <section
          aria-labelledby="queue-table-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="queue-table-heading" className="text-base font-semibold text-slate-900">
              Review Queue ({queue.length})
            </h2>
            <p className="text-xs text-slate-600">
              Click any invoice row to inspect and record a decision.
            </p>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-700">
                  <th scope="col" className="px-3 py-2.5">
                    File Name
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Vendor
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Total
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {queue.map((item) => {
                  const isSelected = item.id === selectedId;
                  const inv = item.editedExtraction;
                  const totalPence = inv ? toPence(inv.total) : null;
                  const totalDisplay =
                    totalPence !== null
                      ? formatMoney(totalPence, inv?.currency)
                      : "—";

                  return (
                    <tr
                      key={item.id}
                      onClick={() => handleSelectRow(item)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                        isSelected ? "bg-blue-50/70" : ""
                      }`}
                    >
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        {item.file.name}
                        <span className="ml-1.5 text-xs text-slate-500">
                          ({formatBytes(item.file.size)})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-800">
                        {inv?.vendor_name ?? "—"}
                      </td>
                      <td className="px-3 py-2.5 font-semibold whitespace-nowrap text-slate-900">
                        {totalDisplay}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <QueueStatusBadge item={item} />
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectRow(item);
                            }}
                            className={`rounded border px-2.5 py-1 text-xs font-semibold ${
                              isSelected
                                ? "border-slate-900 bg-slate-900 text-white"
                                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                            }`}
                          >
                            {isSelected ? "Selected" : "Review"}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${item.file.name} from queue`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveItem(item.id);
                            }}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-900"
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {selectedItem?.dbStatusBanner && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950"
        >
          <strong>Database unavailable:</strong> {selectedItem.dbStatusBanner}
        </div>
      )}

      {/* Split Review View */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
        {/* Left: Invoice Preview */}
        <section
          aria-labelledby="preview-heading"
          className="flex min-h-[480px] flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:sticky lg:top-6"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="preview-heading" className="text-base font-semibold text-slate-900">
              Invoice Preview
            </h2>
            {selectedItem && (
              <span className="truncate text-xs font-medium text-slate-600">
                {selectedItem.file.name}
              </span>
            )}
          </div>

          {!selectedItem ? (
            <div className="mt-4 flex flex-1 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
              Select PDF, PNG, or JPG invoices above to preview them here.
            </div>
          ) : selectedItem.file.type === "application/pdf" ? (
            <div className="mt-4 flex-1 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
              <iframe
                src={selectedItem.previewUrl}
                title={`PDF preview of ${selectedItem.file.name}`}
                className="h-[640px] w-full"
              />
            </div>
          ) : (
            <div className="mt-4 flex flex-1 items-center justify-center overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selectedItem.previewUrl}
                alt={`Preview of ${selectedItem.file.name}`}
                className="max-h-[640px] w-auto rounded object-contain"
              />
            </div>
          )}
        </section>

        {/* Right: Active item status, progress, form, decision */}
        <div className="space-y-6">
          {!selectedItem ? (
            <section
              aria-labelledby="review-placeholder-heading"
              className="flex min-h-[480px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs"
            >
              <h2 id="review-placeholder-heading" className="text-base font-semibold text-slate-900">
                Validation &amp; Triage Review
              </h2>
              <p className="mt-2 max-w-md text-sm text-slate-600">
                Add invoices to the queue and run extraction to review status, edit fields, check bank details, and record audit decisions.
              </p>
            </section>
          ) : selectedItem.queueState === "failed" ? (
            <section
              role="alert"
              className="rounded-xl border border-red-400 bg-red-50 p-5 text-sm text-red-950 shadow-xs"
            >
              <h2 className="text-base font-bold">
                Extraction failed for {selectedItem.file.name}
              </h2>
              <p className="mt-2 font-medium">
                {selectedItem.errorMessage ?? "Unknown extraction failure."}
              </p>
              <button
                type="button"
                disabled={isBatchRunning}
                onClick={() => void processSingleItem(selectedItem)}
                className="mt-4 rounded-lg bg-red-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-900 disabled:opacity-50"
              >
                Retry this invoice
              </button>
            </section>
          ) : selectedItem.queueState === "uploading" ||
            selectedItem.queueState === "reading" ||
            selectedItem.queueState === "checking" ? (
            <section
              aria-live="polite"
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <h2 className="text-base font-semibold text-slate-900">
                Processing {selectedItem.file.name}
              </h2>
              <ol
                aria-label="Extraction progress"
                className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                {PROGRESS_STEPS.map((step, idx) => {
                  const isDone = idx < activeStepIndex;
                  const isActive = idx === activeStepIndex;
                  return (
                    <li
                      key={step.key}
                      aria-current={isActive ? "step" : undefined}
                      className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold ${
                        isActive
                          ? "border-blue-700 bg-blue-50 text-blue-950"
                          : isDone
                            ? "border-emerald-700/40 bg-emerald-50 text-emerald-900"
                            : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          isActive
                            ? "bg-blue-700 text-white"
                            : isDone
                              ? "bg-emerald-700 text-white"
                              : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {isDone ? "✓" : idx + 1}
                      </span>
                      <span>
                        {step.label}
                        {isActive && step.key === "uploading"
                          ? ` (${selectedItem.uploadPercent}%)`
                          : ""}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : selectedItem.queueState === "queued" ||
            selectedItem.queueState === "cancelled" ? (
            <section className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
              <h2 className="text-base font-semibold text-slate-900">
                {selectedItem.queueState === "cancelled"
                  ? "Extraction cancelled"
                  : "Ready in queue"}
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Click &ldquo;Extract &amp; Validate Invoice&rdquo; above to process{" "}
                <span className="font-semibold">{selectedItem.file.name}</span>.
              </p>
            </section>
          ) : (
            selectedItem.originalExtraction &&
            selectedItem.editedExtraction &&
            selectedItem.validation && (
              <>
                <StatusBanner
                  status={selectedItem.validation.status}
                  checks={selectedItem.validation.checks}
                />

                <InvoiceForm
                  original={selectedItem.originalExtraction}
                  edited={selectedItem.editedExtraction}
                  checks={selectedItem.validation.checks}
                  changes={selectedChanges}
                  onChange={handleEditedChange}
                />

                <DecisionPanel
                  status={selectedItem.validation.status}
                  checks={selectedItem.validation.checks}
                  changes={selectedChanges}
                  decidedBy={decidedBy}
                  onDecidedByChange={setDecidedBy}
                  warningsAcknowledged={selectedItem.warningsAcknowledged}
                  onWarningsAcknowledgedChange={(checked) =>
                    updateItem(selectedItem.id, (it) => ({
                      ...it,
                      warningsAcknowledged: checked,
                    }))
                  }
                  isSaving={isSaving}
                  saveError={selectedItem.saveError}
                  decisionRecord={selectedItem.decisionRecord}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onStartNewInvoice={() => handleRemoveItem(selectedItem.id)}
                />

                <details className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                    Original Extracted JSON (Immutable)
                  </summary>
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      {copied ? "Copied!" : "Copy Original JSON"}
                    </button>
                  </div>
                  <pre
                    tabIndex={0}
                    aria-label="Original extracted invoice JSON"
                    className="mt-2 max-h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100"
                  >
                    {JSON.stringify(selectedItem.originalExtraction, null, 2)}
                  </pre>
                </details>
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
