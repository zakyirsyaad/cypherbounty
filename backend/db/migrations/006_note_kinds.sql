BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL search_path TO cipherbounty;

-- V3 triagers send the customer a bug summary instead of a suggested reward.
ALTER TABLE report_notes DROP CONSTRAINT IF EXISTS report_notes_kind_check;
ALTER TABLE report_notes ADD CONSTRAINT report_notes_kind_check
  CHECK (kind IN ('feedback','recommendation','brief'));
COMMIT;
