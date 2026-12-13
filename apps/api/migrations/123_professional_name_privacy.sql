ALTER TABLE public_professional_profiles
  DROP CONSTRAINT professional_profile_name_parts_check,
  ADD CONSTRAINT professional_profile_name_parts_check CHECK (
    (name_last IS NULL AND name_first IS NULL AND name_middle IS NULL)
    OR (agent_id IS NOT NULL AND name_first IS NOT NULL
      AND (name_last IS NULL OR char_length(btrim(name_last)) BETWEEN 1 AND 60)
      AND char_length(btrim(name_first)) BETWEEN 1 AND 60
      AND (name_middle IS NULL OR char_length(btrim(name_middle)) BETWEEN 1 AND 60))
  );

ALTER TABLE users
  ADD COLUMN family_name text CHECK (family_name IS NULL OR char_length(btrim(family_name)) BETWEEN 1 AND 60),
  ADD COLUMN patronymic text CHECK (patronymic IS NULL OR char_length(btrim(patronymic)) BETWEEN 1 AND 60);
