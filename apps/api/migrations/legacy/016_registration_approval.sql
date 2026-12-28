-- Preserve the existing registration flow for legacy and new accounts.
ALTER TABLE users ADD COLUMN registration_approval_state text NOT NULL DEFAULT 'approved'
 CHECK (registration_approval_state IN ('pending','approved','rejected'));
