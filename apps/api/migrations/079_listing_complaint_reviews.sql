ALTER TABLE moderation_cases ADD COLUMN complaint_review boolean NOT NULL DEFAULT false;
ALTER TABLE support_tickets ADD COLUMN moderation_case_id uuid REFERENCES moderation_cases(id);
CREATE INDEX support_ticket_case ON support_tickets(moderation_case_id) WHERE moderation_case_id IS NOT NULL;
-- Keep an open complaint attached to edits while the listing is still public.
CREATE FUNCTION sync_public_complaint_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='published' THEN
    UPDATE moderation_cases SET listing_version=NEW.version
    WHERE listing_id=NEW.id AND complaint_review AND state='pending';
  ELSIF OLD.status='published' THEN
    UPDATE moderation_cases SET state='cancelled',resolved_at=now()
    WHERE listing_id=NEW.id AND complaint_review AND state='pending';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER listing_complaint_version AFTER UPDATE OF version,status ON listings
FOR EACH ROW EXECUTE FUNCTION sync_public_complaint_review();
