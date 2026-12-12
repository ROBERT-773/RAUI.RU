CREATE TABLE professional_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public_professional_profiles(id),
  author_id uuid NOT NULL REFERENCES users(id),
  author_name text NOT NULL CHECK(char_length(btrim(author_name)) BETWEEN 1 AND 80),
  rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
  body text NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 2000),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  CHECK((state='pending' AND decided_at IS NULL AND decided_by IS NULL)
     OR (state<>'pending' AND decided_at IS NOT NULL AND decided_by IS NOT NULL AND decided_by<>author_id)),
  UNIQUE(profile_id,author_id)
);
CREATE INDEX professional_review_public_page ON professional_reviews(profile_id,created_at DESC,id DESC)
  INCLUDE(rating) WHERE state='approved';
CREATE INDEX professional_review_pending ON professional_reviews(created_at,id) WHERE state='pending';
