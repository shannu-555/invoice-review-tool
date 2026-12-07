# Council Discovery Questions & Design Assumptions

Ten questions grouped by theme for a city council accounts payable team, paired with the assumption implemented in this tool.

---

## Theme 1: Document Scope & Triage Rules

1. **Question:** When someone uploads a quote, delivery note, statement, or letter instead of a tax invoice, should clerks ever be allowed to override and approve payment?
   - **Assumption made:** No. `is_invoice === false` raises a `RED` error (`"Do not pay"`) with no override path; the clerk can only reject with a written reason.

2. **Question:** If a real invoice is missing a required field (`vendor_name`, `invoice_number`, `invoice_date`, `total`, or `currency`) because of a poor scan, should it be blocked as `RED` or flagged for the clerk to fill in?
   - **Assumption made:** Missing required fields produce `AMBER` warnings (`"Needs a look"`) rather than `RED` errors so the clerk can enter the value from the side-by-side preview, tick `"I have checked these warnings"`, and have every clerk edit logged in the audit trail.

## Theme 2: Arithmetic, Tax & Currencies

3. **Question:** Supplier PDFs sometimes show 1p rounding differences between `quantity × unit_price`, `subtotal`, and `total`. What rounding tolerance should pass automatically, and how are credit notes or foreign invoices handled?
   - **Assumption made:** All money uses integer pence (`toPence` + `BigInt` multiplication) with a **1p tolerance** (`>= 2p` mismatch fails `RED` with a hint to check discounts, shipping, or deposits). Non-GBP currencies, negative amounts (`"This looks like a credit note"`), and effective VAT rates outside `~0%`, `~5%`, or `~20%` raise `AMBER` warnings.

## Theme 3: Dates & Regional Formats

4. **Question:** How should ambiguous numeric dates (such as `03/04/2025`), stale invoices, and `due_date` rules work?
   - **Assumption made:** Ambiguous numeric dates (`DD/MM` vs `MM/DD` where both parts `<= 12` and unequal) assume UK `DD/MM/YYYY` and warn `AMBER`. Future-dated invoices and `due_date < invoice_date` fail `RED`; invoices older than 12 months and `due_date === invoice_date` warn `AMBER`.

## Theme 4: Duplicate Prevention

5. **Question:** How should duplicate detection handle re-formatted vendor names/invoice numbers (e.g. `INV-0042` vs `INV/42`) and previously rejected submissions?
   - **Assumption made:** Vendor names are normalised (lowercase, punctuation stripped, corporate suffixes dropped) and invoice numbers strip spaces/dashes/slashes and leading zeros. Exact `file_hash` (Rule A) and normalised vendor + invoice number (Rule B) block `RED`; same vendor + total + date with a different number (Rule C) warns `AMBER`. Previously rejected invoices stay in matching and are labelled `"previously rejected"`.

## Theme 5: Bank Details, Payment Fraud & Overrides

6. **Question:** What should happen when a known supplier submits an invoice with different bank sort code or account number details?
   - **Assumption made:** Bank details are stored strictly as a peppered SHA-256 hash (`BANK_HASH_PEPPER`) plus last 4 digits (raw numbers redacted from JSONB). Any mismatch against earlier invoices for that normalised vendor raises a `RED` check: `"Bank details differ from previous invoices from this supplier. Verify by phone using a known number."`

7. **Question:** Who may override a `RED` bank-detail change alert (or any other `RED` error), and what evidence is required?
   - **Assumption made:** Only `bank_details_changed` (when no other `RED` errors exist) may be overridden via `"Override with verification"`, requiring a ≥20-character phone-verification note and a distinct second person's name in `"Second approver"`. Non-invoices, duplicates, future dates, and arithmetic errors can **never** be overridden. (In production, `"Second approver"` must be enforced by real SSO/RBAC rather than a typed name.)

## Theme 6: Payment-System Export & Governance

8. **Question:** What format and columns does the council's payment/ERP system expect for approved invoices?
   - **Assumption made:** `/api/invoices/export` outputs RFC 4180 CSV (`Vendor, Invoice Number, Invoice Date, Due Date, Net (Pounds), VAT (Pounds), Total (Pounds), PO Number, Decided By, Decided At`) with text cells sanitised against spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) and amounts formatted as decimal pounds from integer pence.

9. **Question:** Should uploaded invoice PDFs/images be stored in the database for audit, and what audit immutability is required?
   - **Assumption made:** No raw file bytes are stored in Postgres (data minimisation: SHA-256 `file_hash` + `file_name` only). Audit rows store `original_extraction`, `final_values`, `edited_fields`, `checks`, `decision`, `decision_reason`, `decided_by`, and any bank override fields. The API is append-only (no update/delete endpoints); production requires Postgres-level `REVOKE UPDATE, DELETE` / triggers.

10. **Question:** What authentication and AI privacy controls are acceptable for a pilot vs live council deployment?
    - **Assumption made:** This demo uses a clerk-typed `decided_by` field and an optional shared `APP_ACCESS_CODE` gate, with synthetic invoices only. Live council deployment requires Entra ID / OIDC SSO, role-based separation of duties, and an enterprise/zero-retention AI agreement with formal DPIA approval.
