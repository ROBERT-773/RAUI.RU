CREATE TABLE organization_offices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  address text NOT NULL CHECK (length(address) BETWEEN 3 AND 350),
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,name,address)
);
ALTER TABLE memberships
  ADD COLUMN first_name text,
  ADD COLUMN last_name text,
  ADD COLUMN work_phone text,
  ADD COLUMN work_email text,
  ADD COLUMN office_id uuid,
  ADD FOREIGN KEY (organization_id,office_id) REFERENCES organization_offices(organization_id,id);
