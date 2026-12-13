ALTER TABLE public_professional_profiles
  ADD COLUMN name_last text,
  ADD COLUMN name_first text,
  ADD COLUMN name_middle text,
  ADD CONSTRAINT professional_profile_name_parts_check CHECK (
    (name_last IS NULL AND name_first IS NULL AND name_middle IS NULL)
    OR (agent_id IS NOT NULL AND name_last IS NOT NULL AND name_first IS NOT NULL
      AND char_length(btrim(name_last)) BETWEEN 1 AND 60
      AND char_length(btrim(name_first)) BETWEEN 1 AND 60
      AND (name_middle IS NULL OR char_length(btrim(name_middle)) BETWEEN 1 AND 60))
  );
