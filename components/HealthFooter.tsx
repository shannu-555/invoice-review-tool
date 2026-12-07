"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

interface HealthPayload {
  ok: boolean;
  env: {
    GEMINI_API_KEY: boolean;
    GEMINI_MODEL: boolean;
    GEMINI_FALLBACK_MODEL: boolean;
    DATABASE_URL: boolean;
    APP_ACCESS_CODE: boolean;
  };
  models: {
    primary: string;
    fallback: string;
  };
  database: {
    ok: boolean;
    message: string;
  };
  gemini: {
    ok: boolean;
    model: string | null;
    message: string;
  };
}

function StatusChip({
  label,
  ok,
  detail,
}: {
  label: string;
  ok: boolean;
  detail?: string;
}) {
  return (
    <span
      title={detail}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        ok
          ? "border-emerald-700/30 bg-emerald-50 text-emerald-900"
          : "border-amber-700/40 bg-amber-50 text-amber-950"
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-700" : "bg-amber-700"}`}
      />
      <span>
        {label}: {ok ? "OK" : "Unavailable"}
      </span>
    </span>
  );
}

export default function HealthFooter() {
  const pathname = usePathname();
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    if (pathname === "/access") return;
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) {
        setFetchError(
          res.status === 401
            ? "Sign in to view live system status."
            : `Health check failed (HTTP ${res.status}).`,
        );
        setHealth(null);
        return;
      }
      const data = (await res.json()) as HealthPayload;
      setHealth(data);
    } catch {
      setFetchError("Could not reach /api/health.");
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, [pathname]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <footer className="mt-10 border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-slate-700 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-700">
            Synthetic data only in this deployment
          </span>

          {pathname !== "/access" && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
              <span className="font-semibold text-slate-800">System status:</span>

              {loading && !health ? (
                <span className="text-slate-600">Checking environment, DB, and Gemini…</span>
              ) : fetchError ? (
                <span className="font-medium text-red-800">{fetchError}</span>
              ) : health ? (
                <>
                  <StatusChip
                    label="GEMINI_API_KEY"
                    ok={health.env.GEMINI_API_KEY}
                    detail={
                      health.env.GEMINI_API_KEY
                        ? "GEMINI_API_KEY is set"
                        : "GEMINI_API_KEY is not set"
                    }
                  />
                  <StatusChip
                    label="Gemini"
                    ok={health.gemini.ok}
                    detail={`${health.gemini.message} (primary: ${health.models.primary}, fallback: ${health.models.fallback})`}
                  />
                  <StatusChip
                    label="Database"
                    ok={health.database.ok}
                    detail={health.database.message}
                  />
                  <span className="text-slate-600">
                    Model: <span className="font-mono">{health.models.primary}</span>
                  </span>
                </>
              ) : null}
            </>
          )}
        </div>

        {pathname !== "/access" && (
          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loading}
            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? "Checking…" : "Recheck"}
          </button>
        )}
      </div>
    </footer>
  );
}
