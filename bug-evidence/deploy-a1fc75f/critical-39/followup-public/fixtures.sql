\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  prepared integer;
BEGIN
  IF current_database() <> 'rollback_121' OR current_user <> 'rollback_owner'
    OR (SELECT count(*) FROM schema_migrations) <> 121 THEN
    RAISE EXCEPTION 'This fixture requires the isolated rollback database on schema 121';
  END IF;

  WITH details(title, category, attributes) AS (VALUES
    ('Тест отката · Комната', 'room', '{"area":64,"rooms_in_apartment":3,"room_area":16}'::jsonb),
    ('Тест отката · Загородный дом', 'house', '{"land_area":1000,"country_bedroom_count":3}'::jsonb),
    ('Тест отката · Земельный участок', 'land', '{"area":1200}'::jsonb),
    ('Тест отката · Квартира в новостройке', 'new_build', '{"new_build_completion_status":"under_construction","new_build_completion_year":2028,"new_build_completion_quarter":3,"new_build_finish":"fine","new_build_sale_contract":"participation"}'::jsonb),
    ('Тест отката · Офис', 'commercial', '{"commercial_building_use":"business_center","commercial_access":"passes"}'::jsonb),
    ('Тест отката · Машино-место', 'parking', '{"parking_unit_type":"parking_space","parking_facility_type":"underground"}'::jsonb)
  )
  UPDATE properties AS property
  -- The shared rollback fixture bypasses API validation. For land, migration 031
  -- defines area as the plot area and limits land_area to houses and townhouses.
  SET attributes = (CASE WHEN details.category = 'land'
    THEN property.attributes - 'land_area' ELSE property.attributes END) || details.attributes
  FROM details
  JOIN listings AS listing ON listing.title = details.title
  JOIN users AS seller ON seller.id = listing.seller_id
  WHERE property.id = listing.property_id
    AND property.category_code = details.category
    AND listing.status = 'published'
    AND listing.deal_type = 'sale'
    AND seller.email = 'rollback-owner@e2e.test';
  GET DIAGNOSTICS prepared = ROW_COUNT;
  IF prepared <> 6 THEN
    RAISE EXCEPTION 'Expected six existing synthetic listings, prepared %', prepared;
  END IF;
END;
$$;

COMMIT;
