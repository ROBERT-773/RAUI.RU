ALTER TABLE public_professional_profiles
  ADD COLUMN services text[] NOT NULL DEFAULT '{}'
    CHECK(services <@ ARRAY['buy','sell','rent']::text[] AND cardinality(services) <= 3),
  ADD COLUMN specializations text[] NOT NULL DEFAULT '{}'
    CHECK(specializations <@ ARRAY['secondary','new_build','commercial','countryside']::text[] AND cardinality(specializations) <= 4),
  ADD COLUMN public_inn text CHECK(public_inn IS NULL OR
    (agency_id IS NOT NULL AND public_inn ~ '^[0-9]{10}$' AND left(public_inn,2) <> '00'));

ALTER TABLE public_professional_regions
  ADD COLUMN district_names text[] NOT NULL DEFAULT '{}' CHECK(cardinality(district_names) <= 50);

CREATE INDEX public_professional_agency_inn ON public_professional_profiles(public_inn)
  WHERE public_inn IS NOT NULL;

-- Case folding also works in databases initialized with the C locale.
CREATE FUNCTION professional_directory_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT lower(translate(value,'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё',
                               'абвгдеежзийклмнопрстуфхцчшщъыьэюяе'))
$$;
