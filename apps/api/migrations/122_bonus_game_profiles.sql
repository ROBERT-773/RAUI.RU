CREATE TABLE bonus_game_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bonus_balance integer NOT NULL CHECK (bonus_balance >= 0),
  tokens integer NOT NULL CHECK (tokens >= 0),
  check_in_day date,
  check_in_mood text CHECK (check_in_mood IN ('deal', 'tired', 'focus')),
  completed_scenarios jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(completed_scenarios) = 'object'),
  spin_count integer NOT NULL DEFAULT 0 CHECK (spin_count >= 0),
  last_spin_segment smallint CHECK (last_spin_segment BETWEEN 0 AND 5),
  promoted_channels text[] NOT NULL DEFAULT '{}' CHECK (promoted_channels <@ ARRAY['raui', 'other'] AND cardinality(promoted_channels) <= 2),
  CHECK ((check_in_day IS NULL) = (check_in_mood IS NULL)),
  CHECK ((spin_count = 0) = (last_spin_segment IS NULL))
);
