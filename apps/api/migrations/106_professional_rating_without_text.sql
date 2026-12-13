ALTER TABLE professional_reviews
  DROP CONSTRAINT professional_reviews_body_check,
  ADD CONSTRAINT professional_reviews_body_check CHECK (
    body = '' OR char_length(btrim(body)) BETWEEN 1 AND 2000
  );
