ALTER TABLE buildings
  ADD COLUMN completion_status text
    CHECK (completion_status IN ('under_construction', 'completed')),
  ADD COLUMN version integer NOT NULL DEFAULT 1
    CHECK (version > 0);
