-- 011_super_admin_crm_fixes.sql
-- Adds must_change_password on users and ticket_no (CMP-YYYYMMDD-XXXX) on complaints

ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE complaints ADD COLUMN ticket_no TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_complaints_ticket_no
  ON complaints(ticket_no)
  WHERE ticket_no IS NOT NULL;

UPDATE complaints
SET ticket_no = 'CMP-' || replace(substr(created_at, 1, 10), '-', '') || '-' || printf('%04d', rowid)
WHERE ticket_no IS NULL;
