ALTER TABLE notification_preferences
  ADD COLUMN inquiry_cities text[] NOT NULL DEFAULT '{}'::text[],
  ADD CONSTRAINT inquiry_notification_cities_limit CHECK (cardinality(inquiry_cities) <= 30);
