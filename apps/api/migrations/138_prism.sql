-- Aggregate assistant usage independently of account data and without question text.
CREATE TABLE prism_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT true
);
INSERT INTO prism_settings DEFAULT VALUES;

CREATE TYPE prism_topic AS ENUM (
  'search', 'publish', 'account', 'listings', 'register', 'support', 'filters',
  'clients', 'greeting', 'thanks', 'clarify', 'unknown', 'browse'
);

CREATE TABLE prism_events (
  event_digest bytea PRIMARY KEY CHECK (octet_length(event_digest) = 32),
  session_digest bytea NOT NULL CHECK (octet_length(session_digest) = 32),
  kind text NOT NULL CHECK (kind IN ('open','reopen','close','question','quick','support')),
  topic prism_topic,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind IN ('question','quick')) = (topic IS NOT NULL))
);
CREATE INDEX prism_events_retention ON prism_events (occurred_at);

CREATE TABLE prism_feedback (
  answer_digest bytea PRIMARY KEY CHECK (octet_length(answer_digest) = 32),
  helpful boolean NOT NULL,
  topic prism_topic NOT NULL,
  comment text CHECK (comment IS NULL OR (length(comment) BETWEEN 1 AND 200 AND comment = btrim(comment))),
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prism_feedback_retention ON prism_feedback (received_at);

