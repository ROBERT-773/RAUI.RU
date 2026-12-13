ALTER TABLE public_professional_profiles ADD COLUMN about text NOT NULL DEFAULT '' CHECK (char_length(about) <= 3000);
ALTER TABLE public_professional_profiles ADD COLUMN show_rating boolean NOT NULL DEFAULT true, ADD COLUMN allow_chat boolean NOT NULL DEFAULT true;

CREATE TABLE professional_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public_professional_profiles(id) ON DELETE CASCADE,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 2097152)
);
CREATE INDEX professional_certificates_profile ON professional_certificates(profile_id);
