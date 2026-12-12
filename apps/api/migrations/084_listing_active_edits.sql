CREATE TABLE listing_active_edits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES listings(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','pending','applied','rejected','cancelled')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  listing_version integer NOT NULL CHECK (listing_version > 0),
  property_version integer NOT NULL CHECK (property_version > 0),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE (id, listing_id)
);

CREATE UNIQUE INDEX listing_active_edit_current ON listing_active_edits(listing_id)
WHERE state IN ('draft','pending');

ALTER TABLE moderation_cases ADD COLUMN active_edit_id uuid UNIQUE;
ALTER TABLE moderation_cases ADD CONSTRAINT moderation_active_edit_listing
  FOREIGN KEY (active_edit_id, listing_id) REFERENCES listing_active_edits(id, listing_id);
ALTER TABLE moderation_cases ADD CONSTRAINT moderation_active_edit_is_not_complaint
  CHECK (active_edit_id IS NULL OR NOT complaint_review);

-- Keep the existing pending index usable by the old API's complaint upsert during rollout.
ALTER TABLE moderation_cases DROP CONSTRAINT moderation_cases_state_check;
ALTER TABLE moderation_cases ADD CONSTRAINT moderation_cases_state_check
  CHECK (state IN ('pending','pending_edit','approved','rejected','cancelled')
    AND (state<>'pending_edit' OR active_edit_id IS NOT NULL)
    AND (state<>'pending' OR active_edit_id IS NULL));
CREATE UNIQUE INDEX moderation_one_pending_edit ON moderation_cases(listing_id)
WHERE state='pending_edit';

CREATE FUNCTION cancel_stale_listing_active_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The original proposal remains for audit. Its reviewer must never apply a stale snapshot.
  UPDATE moderation_cases c SET state='cancelled',resolved_at=statement_timestamp()
  FROM listing_active_edits e
  WHERE e.listing_id=NEW.id AND c.active_edit_id=e.id AND c.state='pending_edit'
    AND e.state='pending' AND (NEW.status<>'published' OR NEW.version<>e.listing_version);
  UPDATE listing_active_edits SET state='cancelled',version=version+1,updated_at=statement_timestamp()
  WHERE listing_id=NEW.id AND state='pending'
    AND (NEW.status<>'published' OR NEW.version<>listing_version);
  RETURN NULL;
END $$;

CREATE TRIGGER listing_cancel_stale_active_edit AFTER UPDATE OF version,status ON listings
FOR EACH ROW EXECUTE FUNCTION cancel_stale_listing_active_edit();
