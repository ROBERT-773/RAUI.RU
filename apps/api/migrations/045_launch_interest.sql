CREATE TABLE launch_interest (
  email text NOT NULL CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254),
  phone text NOT NULL CHECK (phone ~ '^\+(7[0-9]{10}|[1-689][0-9]{7,14})$'),
  consent_version text NOT NULL CHECK (char_length(consent_version) > 0),
  consented_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, phone)
);

REVOKE ALL ON TABLE launch_interest FROM PUBLIC;
