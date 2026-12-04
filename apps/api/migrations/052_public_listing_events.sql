-- Guest interactions count towards totals without an identifier for the visitor.
ALTER TABLE analytics_events ALTER COLUMN actor_hash DROP NOT NULL;
