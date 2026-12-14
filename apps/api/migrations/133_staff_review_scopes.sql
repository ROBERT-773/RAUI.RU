-- No assignments or implicit conversion of existing staff grants.
ALTER TABLE staff_permission_grants DROP CONSTRAINT staff_permission_grants_permission_check;
ALTER TABLE staff_permission_grants ADD CONSTRAINT staff_permission_grants_permission_check
  CHECK (permission IN (
    'moderation.read','moderation.decide','registration.read','registration.decide',
    'moderation.photo','moderation.text','support.complaints','support.chat'
  ));

-- A specialist can approve only their part of a pending listing version.
-- The remaining part still requires review. Final decisions use moderation_cases.
CREATE TABLE moderation_scope_approvals (
  case_id uuid NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  listing_version integer NOT NULL,
  scope text NOT NULL CHECK (scope IN ('photo','text')),
  reviewer_id uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 2000),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (case_id, listing_version, scope)
);
