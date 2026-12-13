CREATE TABLE professional_feed_link_drafts (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('yandex','avito','cian','domclick')),
  url text NOT NULL CHECK (length(url) BETWEEN 1 AND 4096),
  host text NOT NULL,
  name text CHECK (length(name) BETWEEN 2 AND 120),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (owner_id, provider)
);

ALTER TABLE professional_feed_definitions ADD COLUMN cabinet_name text CHECK (length(cabinet_name) BETWEEN 2 AND 120);
