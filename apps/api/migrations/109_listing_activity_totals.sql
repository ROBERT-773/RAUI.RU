ALTER TABLE analytics_events DROP CONSTRAINT analytics_events_kind_check;
ALTER TABLE analytics_events ADD CONSTRAINT analytics_events_kind_check
  CHECK (kind IN ('view', 'contact_reveal', 'call_click'));

-- Keep favorite inserts outside the backfill window until their trigger exists.
LOCK TABLE account_listings IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE listing_activity_totals (
  listing_id uuid PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  recorded_views bigint NOT NULL DEFAULT 0 CHECK (recorded_views >= 0),
  favorite_additions bigint NOT NULL DEFAULT 0 CHECK (favorite_additions >= 0),
  call_clicks bigint NOT NULL DEFAULT 0 CHECK (call_clicks >= 0)
);

-- Earlier views already removed by analytics retention cannot be backfilled.
INSERT INTO listing_activity_totals(listing_id, recorded_views)
SELECT listing_id, count(*) FROM analytics_events
WHERE kind = 'view'
GROUP BY listing_id;

CREATE FUNCTION count_listing_activity_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO listing_activity_totals(listing_id, recorded_views, call_clicks)
  VALUES (NEW.listing_id, (NEW.kind = 'view')::integer, (NEW.kind = 'call_click')::integer)
  ON CONFLICT (listing_id) DO UPDATE SET
    recorded_views = listing_activity_totals.recorded_views + EXCLUDED.recorded_views,
    call_clicks = listing_activity_totals.call_clicks + EXCLUDED.call_clicks;
  RETURN NEW;
END;
$$;

CREATE TRIGGER count_listing_activity_event AFTER INSERT ON analytics_events
  FOR EACH ROW WHEN (NEW.kind IN ('view', 'call_click'))
  EXECUTE FUNCTION count_listing_activity_event();

CREATE FUNCTION count_listing_favorite_addition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO listing_activity_totals(listing_id, favorite_additions)
  VALUES (NEW.listing_id, 1)
  ON CONFLICT (listing_id) DO UPDATE SET
    favorite_additions = listing_activity_totals.favorite_additions + 1;
  RETURN NEW;
END;
$$;

CREATE TRIGGER count_listing_favorite_addition AFTER INSERT ON account_listings
  FOR EACH ROW WHEN (NEW.kind = 'favorite')
  EXECUTE FUNCTION count_listing_favorite_addition();
