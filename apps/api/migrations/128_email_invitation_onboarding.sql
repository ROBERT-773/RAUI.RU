ALTER TABLE organization_email_invitations
  ADD COLUMN onboarding_user_id uuid UNIQUE REFERENCES users(id);
