"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

export default function AccessForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();

  const [accessCode, setAccessCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessCode.trim()) {
      setError("Please enter the access code.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessCode }),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          typeof payload?.error === "string"
            ? payload.error
            : "Access denied.",
        );
        return;
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error while verifying access code.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="access-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 id="access-heading" className="text-lg font-bold text-slate-900">
        Demo Access Required
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Enter the shared demo access code to continue to the invoice review tool.
      </p>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label
            htmlFor={inputId}
            className="block text-sm font-semibold text-slate-900"
          >
            Access code
          </label>
          <input
            id={inputId}
            type="password"
            autoComplete="current-password"
            value={accessCode}
            disabled={isSubmitting}
            aria-describedby={error ? errorId : undefined}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setAccessCode(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs"
          />
          {error && (
            <p id={errorId} role="alert" className="mt-1.5 text-xs font-semibold text-red-800">
              {error}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {isSubmitting ? "Verifying…" : "Continue"}
        </button>
      </form>
    </section>
  );
}
