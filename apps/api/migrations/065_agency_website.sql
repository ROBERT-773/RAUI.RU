ALTER TABLE public_professional_profiles
  ADD COLUMN website_url text CHECK (
    website_url IS NULL OR
    (agency_id IS NOT NULL AND length(website_url) <= 2000 AND website_url ~* '^https://')
  );
