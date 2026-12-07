import type { Metadata } from "next";
import Link from "next/link";
import HealthFooter from "@/components/HealthFooter";
import "./globals.css";

export const metadata: Metadata = {
  title: "Council Invoice Triage | Accounts Payable",
  description:
    "Accounts payable supplier invoice extraction, validation, duplicate detection, and audit history.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-GB">
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900 antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-slate-900 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          Skip to main content
        </a>

        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold tracking-tight text-white"
              >
                AP
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">
                  City Council Accounts Payable
                </h1>
                <p className="text-xs text-slate-600">
                  Supplier Invoice Triage &amp; Audit Workbench
                </p>
              </div>
            </div>

            <nav aria-label="Primary" className="flex items-center gap-2">
              <Link
                href="/"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100"
              >
                Review Queue
              </Link>
              <Link
                href="/history"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100"
              >
                History &amp; Export
              </Link>
            </nav>
          </div>
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"
        >
          {children}
        </main>

        <HealthFooter />
      </body>
    </html>
  );
}
