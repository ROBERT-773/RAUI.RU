CREATE TABLE admin_visitor_first_seen (
  visitor_digest bytea PRIMARY KEY CHECK (octet_length(visitor_digest) = 32),
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_visitor_first_seen_time ON admin_visitor_first_seen(first_seen_at);
