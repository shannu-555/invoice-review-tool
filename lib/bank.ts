import { normaliseVendor } from "@/lib/normalise";
import type {
  ExistingInvoiceRecord,
  ExtractedInvoice,
  ValidationCheck,
} from "@/lib/types";

const DEV_FALLBACK_PEPPER = "dev-only-insecure-pepper-set-BANK_HASH_PEPPER";

export class BankHashPepperMissingError extends Error {
  constructor() {
    super(
      "BANK_HASH_PEPPER environment variable must be set in production.",
    );
    this.name = "BankHashPepperMissingError";
  }
}

function getBankHashPepper(): string {
  const configured =
    typeof process !== "undefined" ? process.env?.BANK_HASH_PEPPER?.trim() : "";
  if (configured) return configured;

  if (
    typeof process !== "undefined" &&
    process.env?.NODE_ENV === "production"
  ) {
    throw new BankHashPepperMissingError();
  }
  return DEV_FALLBACK_PEPPER;
}

/**
 * Pure synchronous SHA-256 hex digest (FIPS 180-4) so bank detail hashing
 * works identically in browser validation, Vitest, and Node API routes.
 */
export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const W = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}

export function normaliseBankPart(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function extractAccountLast4(
  accountNumber: string | null | undefined,
): string | null {
  const norm = normaliseBankPart(accountNumber);
  if (!norm) return null;
  return norm.slice(-4);
}

/**
 * Computes a peppered SHA-256 hash (using BANK_HASH_PEPPER env var) and last-4
 * digits from sort code / account number. Returns nulls if no bank details exist.
 */
export function summariseBankDetails(
  sortCode: string | null | undefined,
  accountNumber: string | null | undefined,
  pepperOverride?: string,
): {
  bankDetailsHash: string | null;
  bankAccountLast4: string | null;
} {
  const normSort = normaliseBankPart(sortCode);
  const normAcct = normaliseBankPart(accountNumber);

  if (!normSort && !normAcct) {
    return { bankDetailsHash: null, bankAccountLast4: null };
  }

  // If account number was already redacted to ****1234, do not hash placeholder
  if (accountNumber && accountNumber.trim().startsWith("****")) {
    return {
      bankDetailsHash: null,
      bankAccountLast4: extractAccountLast4(accountNumber),
    };
  }

  const pepper = pepperOverride?.trim() || getBankHashPepper();
  const bankDetailsHash = sha256HexSync(`${pepper}:${normSort}:${normAcct}`);
  const bankAccountLast4 = extractAccountLast4(normAcct);
  return { bankDetailsHash, bankAccountLast4 };
}

function scrubString(
  val: string | null | undefined,
  rawSecrets: ReadonlyArray<string>,
): string | null {
  if (val === null || val === undefined) return null;
  let out = val;
  for (const secret of rawSecrets) {
    if (secret && secret.length >= 6 && out.includes(secret)) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}

/**
 * Redacts raw bank sort code and full account number before storing JSONB
 * snapshots in Postgres without corrupting invoice numbers, POs, or totals.
 */
export function redactBankDetailsForStorage(
  invoice: ExtractedInvoice,
  extraSecrets: ReadonlyArray<string | null | undefined> = [],
): ExtractedInvoice {
  const invDigits = (invoice.invoice_number ?? "").replace(/[^a-zA-Z0-9]/g, "");
  const rawSecrets = [
    invoice.bank_sort_code,
    invoice.bank_account_number,
    normaliseBankPart(invoice.bank_sort_code),
    normaliseBankPart(invoice.bank_account_number),
    ...extraSecrets,
  ]
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    // Require >= 6 chars and avoid scrubbing strings identical to the invoice number
    .filter((s) => s.length >= 6 && s !== invDigits && s !== invoice.invoice_number);

  const last4 = extractAccountLast4(invoice.bank_account_number);
  const maskedAccount = last4 ? `****${last4}` : null;
  const maskedSort = normaliseBankPart(invoice.bank_sort_code)
    ? "[REDACTED]"
    : null;

  const scrubbedNotes = { ...invoice.notes };
  for (const k of Object.keys(scrubbedNotes) as Array<keyof typeof scrubbedNotes>) {
    scrubbedNotes[k] = scrubString(scrubbedNotes[k], rawSecrets);
  }

  let scrubbedSource: ExtractedInvoice["source_text"] = undefined;
  if (invoice.source_text) {
    scrubbedSource = {
      ...invoice.source_text,
      vendor_address: scrubString(invoice.source_text.vendor_address, rawSecrets),
      bank_sort_code: maskedSort,
      bank_account_number: maskedAccount,
    };
  }

  return {
    ...invoice,
    vendor_address: scrubString(invoice.vendor_address, rawSecrets),
    bank_sort_code: maskedSort,
    bank_account_number: maskedAccount,
    notes: scrubbedNotes,
    source_text: scrubbedSource,
  };
}

/**
 * Flags a RED security alert if a known supplier submits an invoice with different
 * bank details compared to earlier stored invoices for that supplier.
 */
export function detectBankDetailChange(
  invoice: ExtractedInvoice,
  existingInvoices: ReadonlyArray<ExistingInvoiceRecord>,
  precomputed?: {
    bankDetailsHash?: string | null;
    bankAccountLast4?: string | null;
  },
): ValidationCheck[] {
  if (!existingInvoices || existingInvoices.length === 0) {
    return [];
  }

  const vendorNorm = normaliseVendor(invoice.vendor_name);
  if (!vendorNorm) {
    return [];
  }

  const computed = precomputed?.bankDetailsHash
    ? {
        bankDetailsHash: precomputed.bankDetailsHash,
        bankAccountLast4:
          precomputed.bankAccountLast4 ??
          extractAccountLast4(invoice.bank_account_number),
      }
    : summariseBankDetails(
        invoice.bank_sort_code,
        invoice.bank_account_number,
      );

  if (!computed.bankDetailsHash) {
    return [];
  }

  const mismatch = existingInvoices.find(
    (prev) =>
      prev.vendor_name_normalised === vendorNorm &&
      Boolean(prev.bank_details_hash) &&
      prev.bank_details_hash !== computed.bankDetailsHash,
  );

  if (!mismatch) {
    return [];
  }

  const prevLast4Hint = mismatch.bank_account_last4
    ? ` (previously ending ${mismatch.bank_account_last4}; current ends ${
        computed.bankAccountLast4 ?? "unknown"
      })`
    : "";

  return [
    {
      id: "bank_details_changed",
      severity: "error",
      field: "bank_account_number",
      message: `Bank details differ from previous invoices from this supplier. Verify by phone using a known number.${prevLast4Hint}`,
    },
  ];
}

/**
 * Only allows "Override with verification" when bank_details_changed is the SOLE
 * blocking error. Never allows override for not-an-invoice, duplicates, future
 * dates, or arithmetic mismatches.
 */
export function canOverrideBankChangeOnly(
  checks: ReadonlyArray<ValidationCheck>,
): boolean {
  const errors = checks.filter((c) => c.severity === "error");
  if (errors.length === 0) return false;
  return errors.every((c) => c.id === "bank_details_changed");
}

export function validateBankOverrideInput(params: {
  note: string;
  secondApprover: string;
  decidedBy: string;
}): { ok: true } | { ok: false; error: string } {
  const note = params.note.trim();
  const secondApprover = params.secondApprover.trim();
  const decidedBy = params.decidedBy.trim();

  if (note.length < 20) {
    return {
      ok: false,
      error:
        'Verification note must be at least 20 characters (e.g. "Verified by phone with ...").',
    };
  }
  if (secondApprover.length < 2) {
    return {
      ok: false,
      error: "Second approver name is required (minimum 2 characters).",
    };
  }
  if (decidedBy && secondApprover.toLowerCase() === decidedBy.toLowerCase()) {
    return {
      ok: false,
      error: "Second approver must be a different person from Decided by.",
    };
  }
  return { ok: true };
}
