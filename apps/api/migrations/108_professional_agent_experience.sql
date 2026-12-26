ALTER TABLE public_professional_profiles
  ADD COLUMN experience_years smallint,
  ADD CONSTRAINT professional_agent_experience_years_check
    CHECK (experience_years IS NULL OR (agent_id IS NOT NULL AND experience_years BETWEEN 0 AND 80));
