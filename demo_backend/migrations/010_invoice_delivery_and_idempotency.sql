-- 010_invoice_delivery_and_idempotency.sql
-- Adds fulfillment_type, delivery_note, and idempotency_key to invoices for Admin-Assisted Create Order

ALTER TABLE invoices ADD COLUMN fulfillment_type TEXT NOT NULL DEFAULT 'DELIVERY';
ALTER TABLE invoices ADD COLUMN delivery_note TEXT NULL;
ALTER TABLE invoices ADD COLUMN idempotency_key TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_idempotency_key
  ON invoices(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
