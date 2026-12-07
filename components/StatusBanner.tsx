"use client";

import type { CheckSeverity, TriageStatus, ValidationCheck } from "@/lib/validate";

interface StatusBannerProps {
  status: TriageStatus;
  checks: ValidationCheck[];
}

const STATUS_META: Record<
  TriageStatus,
  {
    headline: string;
    subtext: string;
    containerClass: string;
    badgeClass: string;
  }
> = {
  GREEN: {
    headline: "Safe to approve",
    subtext: "All automated validation checks passed.",
    containerClass: "border-emerald-700 bg-emerald-50 text-emerald-950",
    badgeClass: "bg-emerald-800 text-white",
  },
  AMBER: {
    headline: "Needs a look",
    subtext: "Warnings were found. Review flagged fields before approving.",
    containerClass: "border-amber-700 bg-amber-50 text-amber-950",
    badgeClass: "bg-amber-800 text-white",
  },
  RED: {
    headline: "Do not pay",
    subtext: "Blocking errors detected. Resolve errors or reject this invoice.",
    containerClass: "border-red-700 bg-red-50 text-red-950",
    badgeClass: "bg-red-800 text-white",
  },
};

const SEVERITY_ORDER: Record<CheckSeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

function StatusIcon({ status }: { status: TriageStatus }) {
  if (status === "GREEN") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        className="h-6 w-6 shrink-0 text-emerald-800"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
      </svg>
    );
  }
  if (status === "AMBER") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        className="h-6 w-6 shrink-0 text-amber-800"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      className="h-6 w-6 shrink-0 text-red-800"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  );
}

function SeverityIcon({ severity }: { severity: CheckSeverity }) {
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
  if (severity === "warning") {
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
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="mt-0.5 h-4 w-4 shrink-0 text-slate-700"
    >
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export default function StatusBanner({ status, checks }: StatusBannerProps) {
  const meta = STATUS_META[status];
  const sortedChecks = [...checks].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  return (
    <section
      aria-labelledby="triage-status-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`rounded-lg border-2 p-4 ${meta.containerClass}`}
      >
        <div className="flex items-start gap-3">
          <StatusIcon status={status} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-bold tracking-wide uppercase ${meta.badgeClass}`}
              >
                {status}
              </span>
              <h2 id="triage-status-heading" className="text-base font-bold">
                {meta.headline}
              </h2>
            </div>
            <p className="mt-1 text-sm">{meta.subtext}</p>
          </div>
        </div>
      </div>

      {sortedChecks.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
            Validation Reasons ({sortedChecks.length})
          </h3>
          <ul className="mt-2 space-y-2">
            {sortedChecks.map((check) => {
              const itemStyle =
                check.severity === "error"
                  ? "border-red-300 bg-red-50 text-red-950"
                  : check.severity === "warning"
                    ? "border-amber-300 bg-amber-50 text-amber-950"
                    : "border-slate-200 bg-slate-50 text-slate-900";
              const labelText =
                check.severity === "error"
                  ? "Error"
                  : check.severity === "warning"
                    ? "Warning"
                    : "Info";

              return (
                <li
                  key={`${check.id}:${check.field}`}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${itemStyle}`}
                >
                  <SeverityIcon severity={check.severity} />
                  <div className="min-w-0 flex-1">
                    <span className="mr-1.5 font-semibold uppercase text-xs">
                      [{labelText}]
                    </span>
                    <span>{check.message}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
