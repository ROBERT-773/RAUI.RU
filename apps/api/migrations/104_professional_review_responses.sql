ALTER TABLE professional_reviews DROP CONSTRAINT professional_reviews_state_check;
ALTER TABLE professional_reviews ADD CONSTRAINT professional_reviews_state_check
  CHECK (state IN ('pending','approved','rejected','removed'));

CREATE TABLE professional_review_replies (
  review_id uuid PRIMARY KEY REFERENCES professional_reviews(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1500),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE TABLE professional_review_appeals (
  review_id uuid PRIMARY KEY REFERENCES professional_reviews(id) ON DELETE CASCADE,
  submitted_by uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1500),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','dismissed','removed')),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  explanation text CHECK (char_length(btrim(explanation)) BETWEEN 1 AND 2000),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  CHECK (
    (state='pending' AND explanation IS NULL AND decided_at IS NULL AND decided_by IS NULL)
    OR (state<>'pending' AND explanation IS NOT NULL AND decided_at IS NOT NULL
      AND decided_by IS NOT NULL AND decided_by<>submitted_by)
  )
);

CREATE INDEX professional_review_appeal_pending
  ON professional_review_appeals(created_at,review_id) WHERE state='pending';
