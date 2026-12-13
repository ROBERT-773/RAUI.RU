CREATE TABLE organization_email_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  invited_by uuid NOT NULL REFERENCES users(id),
  email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  role text NOT NULL CHECK (role IN ('admin', 'member')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  accepted_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  decided_at timestamptz,
  CHECK (expires_at > created_at),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK ((status = 'accepted') = (accepted_by IS NOT NULL))
);

CREATE UNIQUE INDEX organization_email_invitations_live_address
  ON organization_email_invitations (organization_id, email) WHERE status = 'pending';
CREATE INDEX organization_email_invitations_outbox
  ON organization_email_invitations (organization_id, created_at DESC, id DESC) WHERE status = 'pending';
CREATE INDEX organization_email_invitations_sender_time
  ON organization_email_invitations (invited_by, created_at DESC);
