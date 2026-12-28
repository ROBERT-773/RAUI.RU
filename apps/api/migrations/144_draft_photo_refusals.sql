-- Draft feedback only. Never a source of authorization or published media.
CREATE TABLE draft_photo_refusals (
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 21),
  reason text NOT NULL CHECK (reason IN ('size','name','format','person','unrelated','policy','invalid')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (listing_id,id)
);
