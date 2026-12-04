CREATE TABLE organization_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  invited_by uuid NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('admin','member')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (invited_by <> user_id),
  CHECK ((status='pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX organization_invitations_pending_user ON organization_invitations(organization_id,user_id) WHERE status='pending';
CREATE INDEX organization_invitations_recipient ON organization_invitations(user_id,created_at DESC,id DESC) WHERE status='pending';
CREATE INDEX organization_invitations_manager ON organization_invitations(organization_id,created_at DESC,id DESC) WHERE status='pending';
