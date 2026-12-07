import { Suspense } from "react";
import HistoryView from "@/components/HistoryView";

export default function HistoryPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-sm">
          Loading invoice history…
        </div>
      }
    >
      <HistoryView />
    </Suspense>
  );
}
