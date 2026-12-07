const COMPANY_SUFFIXES = new Set([
  "ltd",
  "limited",
  "plc",
  "llp",
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "llc",
  "co",
]);

/**
 * Normalises a supplier/vendor name for deterministic duplicate matching:
 * lowercase, trim, strip punctuation, collapse spaces, and drop trailing
 * corporate suffixes (e.g. ltd, limited, plc, llp, inc).
 */
export function normaliseVendor(name: string | null | undefined): string {
  if (!name) return "";

  // Remove apostrophes inside words (e.g. "Sainsbury's" -> "sainsburys")
  // and replace other punctuation with spaces so words don't merge.
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  const tokens = cleaned.split(" ");
  while (tokens.length > 1 && COMPANY_SUFFIXES.has(tokens[tokens.length - 1])) {
    tokens.pop();
  }

  // Handle single-token suffix input gracefully if someone literally entered "Ltd"
  if (tokens.length === 1 && COMPANY_SUFFIXES.has(tokens[0])) {
    return "";
  }

  return tokens.join(" ");
}

/**
 * Normalises an invoice number for deterministic duplicate matching:
 * uppercase, strip spaces, dashes, and slashes, and strip leading zeros
 * from numeric segments (e.g. "INV-0042", "inv 42", "INV/42" -> "INV42").
 */
export function normaliseInvoiceNumber(invoiceNumber: string | null | undefined): string {
  if (!invoiceNumber) return "";

  const upper = invoiceNumber.toUpperCase().trim();
  if (!upper) return "";

  // Strip leading zeros on each numeric run, then remove spaces, dashes, slashes.
  const withoutLeadingZeros = upper.replace(/\d+/g, (digits) => {
    const stripped = digits.replace(/^0+/, "");
    return stripped.length > 0 ? stripped : "0";
  });

  return withoutLeadingZeros.replace(/[\s\-/]+/g, "");
}
