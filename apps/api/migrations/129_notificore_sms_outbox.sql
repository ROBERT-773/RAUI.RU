CREATE TABLE sms_notificore_outbox (
  id uuid PRIMARY KEY,
  sealed bytea,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','accepted','rejected')),
  delivery_error text CHECK (delivery_error IN ('invalid_number','insufficient_balance','temporarily_unavailable')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  next_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  lease_id uuid,
  CHECK ((state IN ('queued','sending')) = (sealed IS NOT NULL)),
  CHECK ((state='rejected') = (delivery_error IS NOT NULL)),
  CHECK ((state='sending') = (lease_id IS NOT NULL))
);

CREATE INDEX sms_notificore_outbox_runnable
  ON sms_notificore_outbox (next_at,id) WHERE state IN ('queued','sending');
CREATE INDEX sms_notificore_outbox_expiry ON sms_notificore_outbox (expires_at);
