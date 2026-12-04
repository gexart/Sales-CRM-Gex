-- Automatic payment reminders chosen per invoice. No row: the invoice follows the company setting.
CREATE TABLE billing_invoice_reminders (
  invoice_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
