ALTER TABLE saved_searches
  ADD COLUMN subscription_generation integer NOT NULL DEFAULT 0,
  ADD COLUMN subscription_since timestamptz,
  ADD COLUMN subscription_cursor bigint,
  ADD COLUMN subscription_due_at timestamptz;

-- Historical searches never gave consent to this delivery channel.
UPDATE saved_searches SET subscription_enabled = false WHERE subscription_enabled;
ALTER TABLE saved_searches ADD CONSTRAINT saved_search_email_state CHECK (
  subscription_enabled = (subscription_since IS NOT NULL) AND
  subscription_enabled = (subscription_cursor IS NOT NULL) AND
  subscription_enabled = (subscription_due_at IS NOT NULL)
);
CREATE INDEX saved_search_email_due ON saved_searches(subscription_due_at,id)
  WHERE subscription_enabled;
CREATE INDEX saved_search_email_since ON saved_searches(subscription_since)
  WHERE subscription_enabled;

CREATE FUNCTION reset_saved_search_email_on_filter_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.definition IS DISTINCT FROM OLD.definition THEN
    NEW.subscription_enabled := false;
    NEW.subscription_generation := OLD.subscription_generation + 1;
    NEW.subscription_since := NULL;
    NEW.subscription_cursor := NULL;
    NEW.subscription_due_at := NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER saved_search_email_filter_change
  BEFORE UPDATE OF definition ON saved_searches
  FOR EACH ROW EXECUTE FUNCTION reset_saved_search_email_on_filter_change();

-- Populated only by the publication service for first-time public offers.
CREATE TABLE saved_search_publications (
  listing_id uuid PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  published_at timestamptz NOT NULL,
  dispatch_order bigint UNIQUE
);
CREATE SEQUENCE saved_search_publication_dispatch_order AS bigint;
ALTER SEQUENCE saved_search_publication_dispatch_order OWNED BY saved_search_publications.dispatch_order;
CREATE INDEX saved_search_publications_pending ON saved_search_publications(published_at,listing_id)
  WHERE dispatch_order IS NULL;
