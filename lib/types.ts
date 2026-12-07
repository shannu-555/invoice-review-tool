export type ConfidenceLevel = "low" | "medium" | "high";

export interface ExtractedLineItem {
  description: string | null;
  quantity: number | null;
  unit_price: number | null;
  line_total: number | null;
}

export interface FieldConfidence {
  vendor_name: ConfidenceLevel;
  vendor_address: ConfidenceLevel;
  invoice_number: ConfidenceLevel;
  invoice_date: ConfidenceLevel;
  due_date: ConfidenceLevel;
  currency: ConfidenceLevel;
  po_number: ConfidenceLevel;
  line_items: ConfidenceLevel;
  subtotal: ConfidenceLevel;
  tax_amount: ConfidenceLevel;
  tax_rate: ConfidenceLevel;
  total: ConfidenceLevel;
}

export interface FieldNotes {
  vendor_name: string | null;
  vendor_address: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  po_number: string | null;
  line_items: string | null;
  subtotal: string | null;
  tax_amount: string | null;
  tax_rate: string | null;
  total: string | null;
  general: string | null;
}

export interface FieldSourceText {
  vendor_name: string | null;
  vendor_address: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  po_number: string | null;
  line_items: string | null;
  subtotal: string | null;
  tax_amount: string | null;
  tax_rate: string | null;
  total: string | null;
  bank_sort_code?: string | null;
  bank_account_number?: string | null;
}

export interface ExtractedInvoice {
  is_invoice: boolean;
  document_type: string | null;
  vendor_name: string | null;
  vendor_address: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  invoice_date_raw: string | null;
  due_date: string | null;
  due_date_raw: string | null;
  currency: string | null;
  po_number: string | null;
  bank_sort_code?: string | null;
  bank_account_number?: string | null;
  line_items: ExtractedLineItem[];
  subtotal: number | null;
  tax_amount: number | null;
  tax_rate: number | null;
  total: number | null;
  confidence: FieldConfidence;
  notes: FieldNotes;
  source_text?: FieldSourceText;
}

export interface ExtractApiResponse {
  extraction: ExtractedInvoice;
  secondOpinionChecks?: ValidationCheck[];
  meta: {
    fileHash: string;
    mimeType: string;
    sizeBytes: number;
    model: string;
    secondOpinionEnabled: boolean;
    secondOpinionModel?: string | null;
    extractedAt: string;
  };
}

export type CheckSeverity = "error" | "warning" | "info";
export type TriageStatus = "GREEN" | "AMBER" | "RED";

export interface ValidationCheck {
  id: string;
  severity: CheckSeverity;
  message: string;
  field: string;
}

export interface ValidationResult {
  status: TriageStatus;
  checks: ValidationCheck[];
}

export type InvoiceDecision = "approved" | "rejected";

export interface ExistingInvoiceRecord {
  id: string;
  created_at: string;
  decided_at: string;
  file_hash: string;
  file_name: string;
  vendor_name: string | null;
  vendor_name_normalised: string;
  invoice_number: string | null;
  invoice_number_normalised: string;
  invoice_date: string | null;
  total_pence: number | null;
  currency: string | null;
  status: TriageStatus;
  decision: InvoiceDecision;
  decided_by: string;
  bank_details_hash?: string | null;
  bank_account_last4?: string | null;
}
