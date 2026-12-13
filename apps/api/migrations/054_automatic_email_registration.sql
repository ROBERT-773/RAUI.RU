-- Record automatic email decisions without assigning a human reviewer.
ALTER TABLE registration_approval_requests
  ADD COLUMN approved_by_email boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT registration_approval_requests_check,
  ADD CONSTRAINT registration_approval_decision_check CHECK (
    (state = 'pending' AND NOT approved_by_email AND reviewer_id IS NULL AND reason IS NULL AND resolved_at IS NULL)
    OR (state IN ('approved', 'rejected') AND NOT approved_by_email AND reviewer_id IS NOT NULL
        AND reason IS NOT NULL AND length(btrim(reason)) BETWEEN 3 AND 2000 AND resolved_at IS NOT NULL)
    OR (state = 'approved' AND approved_by_email AND reviewer_id IS NULL AND reason IS NULL AND resolved_at IS NOT NULL)
  );

CREATE FUNCTION approve_registration_by_email(applicant uuid) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  request_id uuid;
BEGIN
  -- Use the same lock order as a manual decision: applicant, then request.
  PERFORM 1 FROM users u WHERE u.id = applicant AND u.active
    AND u.registration_approval_state = 'pending' AND u.email_verified_at IS NOT NULL
    AND u.role IN ('buyer','owner','agent','agency','developer')
    AND NOT EXISTS (SELECT 1 FROM staff_permission_grants g WHERE g.user_id = u.id)
    FOR UPDATE OF u;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE registration_approval_requests SET state = 'approved', approved_by_email = true,
    resolved_at = clock_timestamp()
    WHERE user_id = applicant AND state = 'pending' RETURNING id INTO request_id;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE users SET registration_approval_state = 'approved', updated_at = clock_timestamp() WHERE id = applicant;
  INSERT INTO audit_events(actor_id,action,entity_type,entity_id,data)
    VALUES (NULL,'auth.registration.approved_by_email','user',applicant,jsonb_build_object('requestId', request_id));
  RETURN true;
END;
$$;
