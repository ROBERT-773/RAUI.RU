CREATE VIEW listing_project_search_links AS
SELECT l.id AS listing_id, developer.id AS developer_id,
       developer.name AS developer_name, developer.active AS developer_active,
       complex.id AS complex_id,
       complex.name AS complex_name
FROM listings l
JOIN properties p ON p.id=l.property_id
JOIN buildings b ON b.id=p.building_id
JOIN residential_complexes complex ON complex.id=b.complex_id
  AND complex.organization_id=b.organization_id
JOIN organizations developer ON developer.id=complex.organization_id
  AND developer.kind='developer';

INSERT INTO search_jobs(listing_id)
SELECT published.id FROM public_search_listings published
JOIN listing_project_search_links project ON project.listing_id=published.id
ON CONFLICT(listing_id) DO UPDATE SET revision=nextval('search_revision'),updated_at=now();
