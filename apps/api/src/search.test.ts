import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { validateParkingAttributes } from './common/parking-attributes';
import {
  newBuildFactsOf,
  publicNewBuildAttributes,
} from './common/new-build-facts';
import {
  searchSchema,
  searchWithoutCursorSchema,
  indexQuery,
  sortSpec,
} from './modules/search/contracts';
import { listingMapping, SearchIndex } from './modules/search/index';
import { documentOf, PublicRow, Search } from './modules/search/search';
import { RegionCatalogue, loadRegionDocuments } from './modules/geo/regions';
test('the apartment group is sale only, while older exact categories stay exact', () => {
  const categoryGroup = 'apartments_for_sale';
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const invalid of [
      { categoryGroup },
      { categoryGroup, dealType: 'long_rent' },
      { categoryGroup, dealType: 'short_rent' },
      { categoryGroup, dealType: 'sale', category: 'apartment' },
      { categoryGroup: 'any_apartment', dealType: 'sale' },
    ])
      assert.equal(schema.safeParse(invalid).success, false);

    const selection = schema.parse({
      categoryGroup,
      dealType: 'sale',
      price: { max: 8_000_000 },
    });
    assert.equal(selection.categoryGroup, categoryGroup);
    const { bool } = indexQuery(selection);
    assert.deepEqual(
      bool.filter.filter((term) => JSON.stringify(term).includes('category')),
      [{ terms: { category: ['apartment', 'new_build', 'secondary'] } }],
    );
    assert.ok(
      bool.filter.some((term) => JSON.stringify(term).includes('8000000')),
    );
    assert.ok(
      bool.filter.some((term) => JSON.stringify(term).includes('deal_type')),
    );
    assert.deepEqual(z.toJSONSchema(schema, { io: 'input' }).anyOf, [
      { not: { required: ['categoryGroup'] } },
      {
        properties: { dealType: { enum: ['sale'] } },
        required: ['dealType'],
        not: { required: ['category'] },
      },
    ]);
  }
  assert.equal(
    searchWithoutCursorSchema.safeParse({ cursor: 'old' }).success,
    false,
  );
  const exact = indexQuery(
    searchSchema.parse({ category: 'apartment', dealType: 'sale' }),
  );
  assert.deepEqual(
    exact.bool.filter.filter((term) =>
      JSON.stringify(term).includes('category'),
    ),
    [{ term: { category: 'apartment' } }],
  );
});

test('developer and complex search match independent UUID terms', () => {
  const developerId = 'c6047201-b641-44af-9f2b-6e9a205fc0aa';
  const complexId = '31bb2b08-b949-472e-852d-23a247d1c30e';
  const { bool } = indexQuery(searchSchema.parse({ developerId, complexId }));
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        JSON.stringify({ term: { developer_id: developerId } }),
    ),
  );
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        JSON.stringify({ term: { complex_id: complexId } }),
    ),
  );
  assert.equal(
    searchSchema.safeParse({ developerId: 'company name' }).success,
    false,
  );
});

test('accessibility search requires confirmed facts in an apartment category', () => {
  const attributes = {
    accessible_building_entrance: true,
    accessible_elevator_90cm: true,
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const scope of [
      { category: 'apartment', dealType: 'long_rent' },
      { category: 'secondary', dealType: 'sale' },
      { category: 'new_build', dealType: 'sale' },
      { categoryGroup: 'apartments_for_sale', dealType: 'sale' },
    ])
      assert.deepEqual(
        schema.parse({ ...scope, attributes }).attributes,
        attributes,
      );
    for (const input of [
      { attributes },
      { category: 'room', attributes },
      { category: 'house', attributes },
      {
        category: 'apartment',
        attributes: { accessible_building_entrance: false },
      },
      {
        category: 'apartment',
        attributes: { accessible_building_entrance: 'true' },
      },
    ])
      assert.equal(schema.safeParse(input).success, false);
  }
  const filters = indexQuery(
    searchSchema.parse({ category: 'apartment', attributes }),
  ).bool.filter.map((filter) => JSON.stringify(filter));
  for (const code of Object.keys(attributes))
    assert.ok(
      filters.some(
        (filter) =>
          filter.includes('"attributes.code":"' + code + '"') &&
          filter.includes('"attributes.boolean":true'),
      ),
    );
});

test('search contract validates finite ranges, strict attributes, bounds and closed polygon', () => {
  for (const value of [
    { price: { min: 10, max: 1 } },
    { bounds: [180, 0, -180, 10] },
    {
      polygon: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
    },
    { attributes: { private_key: 'secret' } },
    { limit: 1000 },
    { price: { min: Infinity } },
  ])
    assert.equal(searchSchema.safeParse(value).success, false);
  assert.equal(
    searchSchema.safeParse({
      attributes: {
        rooms: { min: 2 },
        elevator: true,
        metro_walk_minutes: { max: 10 },
        refrigerator: false,
        kitchen_furniture: true,
        dishwasher: true,
        allows_pets: true,
        allows_smoking: true,
        rent_deposit: { max: 0 },
        rent_commission: { max: 50 },
        utilities_included: false,
        separate_entrance: true,
        commercial_property_type: 'Офис',
        commercial_building_class: 'B+',
        commercial_finish: 'С отделкой',
      },
      bounds: [37, 55, 38, 56],
    }).success,
    true,
  );
});
test('filters stay nested and ranges preserve zero; sort has unique tie-breaker', () => {
  const query = indexQuery(
    searchSchema.parse({
      price: { min: 0 },
      attributes: { rooms: { min: 2, max: 4 }, elevator: true },
      q: 'квртира',
    }),
  );
  const serialized = JSON.stringify(query);
  assert.match(serialized, /nested/);
  assert.match(serialized, /fuzziness/);
  assert.match(serialized, /gte":0/);
  assert.deepEqual(sortSpec('price_asc'), [
    { price: { order: 'asc', missing: '_last' } },
    { id: 'asc' },
  ]);
});
test('house search uses independent numeric filters for building and land areas', () => {
  const { bool } = indexQuery(
    searchSchema.parse({
      category: 'house',
      attributes: { area: { max: 180 }, land_area: { min: 629 } },
    }),
  );
  const areaFilter = (code: string, range: { gte?: number; lte?: number }) => ({
    nested: {
      path: 'attributes',
      query: {
        bool: {
          filter: [
            { term: { 'attributes.code': code } },
            { range: { 'attributes.number': range } },
          ],
        },
      },
    },
  });
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        JSON.stringify(areaFilter('area', { lte: 180 })),
    ),
  );
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        JSON.stringify(areaFilter('land_area', { gte: 629 })),
    ),
  );
});
test('confirmed property filters use their stored value types and deal terms need the matching deal', () => {
  const attributes = {
    window_view: 'Во двор',
    land_status: 'ИЖС',
    electricity: true,
    gas_supply: true,
    water_supply: true,
    sewerage: true,
    heating: false,
  };
  const sale = indexQuery(
    searchSchema.parse({
      attributes,
      dealType: 'sale',
      saleType: 'alternative',
      prepayment: '1 месяц',
      hasPhotos: true,
    }),
  ).bool.filter;
  assert.ok(
    sale.some(
      (filter) =>
        JSON.stringify(filter) === '{"term":{"sale_type":"alternative"}}',
    ),
  );
  assert.ok(
    sale.some(
      (filter) => JSON.stringify(filter) === '{"term":{"has_photos":true}}',
    ),
  );
  assert.doesNotMatch(JSON.stringify(sale), /prepayment/);
  for (const [code, value] of Object.entries(attributes)) {
    const typed = typeof value === 'string' ? 'keyword' : 'boolean';
    assert.ok(
      sale.some(
        (filter) =>
          JSON.stringify(filter) ===
          JSON.stringify({
            nested: {
              path: 'attributes',
              query: {
                bool: {
                  filter: [
                    { term: { 'attributes.code': code } },
                    { term: { ['attributes.' + typed]: value } },
                  ],
                },
              },
            },
          }),
      ),
    );
  }
  const rental = indexQuery(
    searchSchema.parse({
      dealType: 'long_rent',
      saleType: 'alternative',
      prepayment: '1 месяц',
      hasPhotos: false,
    }),
  ).bool.filter;
  assert.ok(
    rental.some(
      (filter) =>
        JSON.stringify(filter) === '{"term":{"prepayment":"1 месяц"}}',
    ),
  );
  assert.doesNotMatch(JSON.stringify(rental), /sale_type|has_photos/);
  const anyDeal = indexQuery(
    searchSchema.parse({
      saleType: 'alternative',
      prepayment: '1 месяц',
    }),
  ).bool.filter;
  assert.doesNotMatch(JSON.stringify(anyDeal), /sale_type|prepayment/);
  for (const filter of [
    { hasPhotos: 'true' },
    { saleType: 'urgent' },
    { prepayment: 'Неизвестно' },
    { attributes: { electricity: 'true' } },
    { attributes: { window_view: true } },
    { attributes: { online_viewing: true } },
  ])
    assert.equal(searchSchema.safeParse(filter).success, false);
});
test('metro alternatives apply the walking limit to the matching station slot', () => {
  const input = searchSchema.parse({
    metroStations: ['Тверская', 'Сокол', 'Сокол'],
    attributes: { metro: 'Перово', metro_walk_minutes: { max: 10 } },
  });
  assert.deepEqual(input.metroStations, ['Сокол', 'Тверская']);
  const filters = indexQuery(input).bool.filter;
  const alternatives = [
    ['metro', 'metro_walk_minutes'],
    ['additional_metro', 'additional_metro_walk_minutes'],
    ['metro_3', 'metro_3_walk_minutes'],
    ['metro_4', 'metro_4_walk_minutes'],
  ].map(([stationCode, timeCode]) => ({
    bool: {
      filter: [
        {
          nested: {
            path: 'attributes',
            query: {
              bool: {
                filter: [
                  { term: { 'attributes.code': stationCode } },
                  { terms: { 'attributes.keyword': ['Сокол', 'Тверская'] } },
                ],
              },
            },
          },
        },
        {
          nested: {
            path: 'attributes',
            query: {
              bool: {
                filter: [
                  { term: { 'attributes.code': timeCode } },
                  { range: { 'attributes.number': { lte: 10 } } },
                ],
              },
            },
          },
        },
      ],
    },
  }));
  assert.deepEqual(
    filters.find((filter) =>
      JSON.stringify(filter).includes('metro_walk_minutes'),
    ),
    { bool: { minimum_should_match: 1, should: alternatives } },
  );
  assert.doesNotMatch(JSON.stringify(filters), /Перово/);
  for (const value of [[], [' '], [17], Array(301).fill('Сокол')])
    assert.equal(
      searchSchema.safeParse({ metroStations: value }).success,
      false,
    );
});
test('result ordering supports all public choices with a stable pagination tie-breaker', () => {
  for (const [value, field, order] of [
    ['price_m2_asc', 'price_per_m2', 'asc'],
    ['price_m2_desc', 'price_per_m2', 'desc'],
    ['oldest', 'published_at', 'asc'],
    ['street_asc', 'street_sort', 'asc'],
  ]) {
    const sort = searchSchema.parse({ sort: value }).sort;
    assert.deepEqual(sortSpec(sort), [
      {
        [field!]: {
          order,
          missing: '_last',
          ...(field === 'street_sort' && { unmapped_type: 'keyword' }),
        },
      },
      { id: 'asc' },
    ]);
  }
  assert.deepEqual(
    sortSpec(searchSchema.parse({ sort: 'metro_walk_asc' }).sort),
    [
      {
        'attributes.number': {
          order: 'asc',
          missing: '_last',
          nested: {
            path: 'attributes',
            filter: { term: { 'attributes.code': 'metro_walk_minutes' } },
          },
        },
      },
      { id: 'asc' },
    ],
  );
});
test('bonus bumps are opt-in and keep the original two newest cursor keys', () => {
  assert.deepEqual(sortSpec('newest'), [
    { published_at: { order: 'desc', missing: '_last' } },
    { id: 'asc' },
  ]);
  const [sort, tieBreaker, ...otherKeys] = sortSpec('newest', true);
  assert.deepEqual(tieBreaker, { id: 'asc' });
  assert.deepEqual(otherKeys, []);
  const script = (
    sort as {
      _script?: { type: string; order: string; script: { source: string } };
    }
  )._script;
  assert.equal(script?.type, 'number');
  assert.equal(script?.order, 'desc');
  assert.match(
    script?.script.source ?? '',
    /doc\.containsKey\('bonus_bumped_at'\)/,
  );
  assert.match(script?.script.source ?? '', /doc\['published_at'\]/);
  assert.deepEqual(sortSpec('price_asc', true), sortSpec('price_asc'));
  assert.deepEqual(sortSpec('relevance', true), sortSpec('relevance'));
});

test('bonus bump date extends both new and existing search index mappings', async () => {
  assert.deepEqual(listingMapping.mappings.properties.bonus_bumped_at, {
    type: 'date',
  });
  let updated = false;
  await SearchIndex.prototype.initialize.call({
    alias: 'listings',
    exists: async () => true,
    request: async (
      path: string,
      method: string,
      body: { properties: Record<string, unknown> },
    ) => {
      assert.equal(path, '/listings/_mapping');
      assert.equal(method, 'PUT');
      assert.deepEqual(body.properties.bonus_bumped_at, { type: 'date' });
      assert.deepEqual(body.properties.availability_confirmed_at, {
        type: 'date',
      });
      assert.deepEqual(body.properties.move_in_amount, { type: 'double' });
      assert.deepEqual(body.properties.no_commission, { type: 'boolean' });
      updated = true;
    },
  });
  assert.ok(updated);
});

test('public sitemap keeps its default XML size and accepts bounded HTML batches after an exclusive UUID', async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const after = '2a8337c2-3020-44e3-9840-1074effde476';
  await search.sitemap();
  await search.sitemap({ after, limit: '21' });
  await search.sitemap({ scope: 'professionals' });
  for (const limit of ['0', '-1', '1.2', '01', '2e1', '50000', '', ['1', '2']])
    await assert.rejects(() => search.sitemap({ limit }));
  assert.deepEqual(
    calls.map(({ values }) => values),
    [
      [null, 49999],
      [after, 21],
      [null, 49999],
    ],
  );
  assert.match(calls[1]!.sql, /id>\$1\) ORDER BY id LIMIT \$2/);
});

test('live metro selection shares one station array across paired station and time predicates', async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  assert.deepEqual(
    await search.eligible(
      ['fixture-id'],
      searchSchema.parse({
        metroStations: ['Тверская', 'Сокол', 'Сокол'],
        attributes: { metro_walk_minutes: { max: 12 } },
      }),
    ),
    [],
  );
  assert.equal((calls[0]!.sql.match(/=ANY\(\$2::text\[\]\)/g) ?? []).length, 4);
  assert.equal((calls[0]!.sql.match(/ OR /g) ?? []).length, 3);
  assert.deepEqual(calls[0]!.values, [
    ['fixture-id'],
    ['Сокол', 'Тверская'],
    'metro',
    'metro_walk_minutes',
    12,
    'additional_metro',
    'additional_metro_walk_minutes',
    12,
    'metro_3',
    'metro_3_walk_minutes',
    12,
    'metro_4',
    'metro_4_walk_minutes',
    12,
  ]);
});

test('move-in and commission constraints apply before pagination and survive saved searches', () => {
  const scope = { dealType: 'long_rent', sellerType: 'owner' };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const category of [
      'apartment',
      'room',
      'aparthotel',
      'house',
      'townhouse',
      undefined,
    ]) {
      const parsed = schema.parse({
        ...scope,
        category,
        moveInMax: 1,
        noCommission: true,
      });
      const filters = indexQuery(parsed).bool.filter;
      assert.ok(
        filters.some(
          (item) => JSON.stringify(item) === '{"term":{"seller_type":"owner"}}',
        ),
      );
      assert.ok(
        filters.some(
          (item) => JSON.stringify(item) === '{"term":{"no_commission":true}}',
        ),
      );
      assert.ok(
        filters.some(
          (item) =>
            JSON.stringify(item) === '{"range":{"move_in_amount":{"lte":1}}}',
        ),
      );
      if (!category)
        assert.ok(
          filters.some((item) =>
            JSON.stringify(item).includes('"terms":{"category"'),
          ),
        );
    }
    for (const filter of [{ noCommission: true }, { moveInMax: 90000 }]) {
      for (const dealType of ['sale', 'short_rent', undefined])
        assert.equal(schema.safeParse({ ...filter, dealType }).success, false);
      for (const category of [
        'land',
        'parking',
        'commercial',
        'secondary',
        'new_build',
      ])
        assert.equal(
          schema.safeParse({ ...scope, ...filter, category }).success,
          false,
        );
    }
    for (const moveInMax of [0, -1, 1.5, '50000', null, 1_000_000_000_000_000])
      assert.equal(schema.safeParse({ ...scope, moveInMax }).success, false);
    assert.equal(
      schema.safeParse({ ...scope, noCommission: 'true' }).success,
      false,
    );
    assert.deepEqual(
      indexQuery(schema.parse({ noCommission: false })),
      indexQuery(schema.parse({})),
    );
    assert.equal(
      schema.parse({ dealType: 'sale', sellerType: 'owner' }).sellerType,
      'owner',
    );
  }
});

test('search indexes only exact move-in costs and explicit confirmation, never private terms', async () => {
  const row: PublicRow = {
    id: 'rental',
    title: 'Аренда',
    description: '',
    address: '',
    locality: '',
    district: '',
    category: 'room',
    deal_type: 'long_rent',
    price: 50000,
    price_per_m2: null,
    attributes: {},
    seller_type: 'owner',
    source_type: 'direct',
    longitude: 37,
    latitude: 55,
    published_at: new Date(),
  };
  const rental_payment = {
    prepayment: '1 месяц',
    deposit: 0,
    commission: 0,
    rentalPartnerBonusPercent: 10,
  };
  const index = (terms: Record<string, unknown>) =>
    documentOf({ ...row, rental_payment: terms });
  assert.equal(index(rental_payment).move_in_amount, 50000);
  assert.equal(index(rental_payment).no_commission, true);
  assert.equal(index({ commission: 0 }).move_in_amount, undefined);
  assert.equal(index({ commission: 0 }).no_commission, true);
  for (const commission of [undefined, null, '0', -10, 125]) {
    const document = index({ ...rental_payment, commission });
    assert.equal(document.move_in_amount, undefined);
    assert.equal(document.no_commission, undefined);
  }
  for (const prepayment of [
    'Без предоплаты',
    '3 месяца и более',
    '4 месяца и более',
    undefined,
  ])
    assert.equal(
      index({ ...rental_payment, prepayment }).move_in_amount,
      undefined,
    );
  assert.equal(
    index({
      ...rental_payment,
      prepayment: '2 месяца',
      commission: 25,
      deposit: 500,
    }).move_in_amount,
    113000,
  );
  assert.equal(
    index({ prepayment: '3 месяца', commissionFixed: 123.45, deposit: 100 })
      .move_in_amount,
    150223.45,
  );
  const fee = {
    prepayment: '1 месяц',
    deposit: 100,
    commissionFixed: 200,
    commissionPayer: 'owner',
  };
  assert.equal(index(fee).no_commission, true);
  assert.equal(index(fee).move_in_amount, 50100);
  assert.equal(
    index({ ...fee, commissionPayer: 'tenant' }).no_commission,
    false,
  );
  assert.equal(
    index({ ...fee, commissionPayer: 'tenant' }).move_in_amount,
    50300,
  );
  assert.equal(index(fee).availability_confirmed_at, undefined);
  assert.equal(
    documentOf({ ...row, rental_payment, category: 'commercial' })
      .no_commission,
    undefined,
  );
  assert.equal(
    documentOf({ ...row, rental_payment, deal_type: 'short_rent' })
      .move_in_amount,
    undefined,
  );
  const confirmed = new Date('2026-01-10T00:00:00Z');
  const asset = {
    rental_payment,
    availability_confirmed_at: confirmed,
    organization_kind: 'agency',
  };
  const doc = documentOf({ ...row, ...asset });
  assert.equal(doc.availability_confirmed_at, confirmed);
  assert.equal(doc.seller_type, 'agency');
  const search = new Search(
    {
      rows: async () => [
        { ...asset, listing_id: row.id, photo_ids: [], paidPlacement: null },
      ],
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {
      attach: async (rows: unknown[]) => rows,
    } as unknown as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const [card] = await search.cards([row]);
  assert.equal(card?.seller_type, 'agency');
  assert.equal(card?.availabilityConfirmedAt, confirmed.toISOString());
  assert.equal(card?.moveInAmount, 50000);
  assert.equal(card?.noCommission, true);
  assert.deepEqual(card?.rentalTerms, {
    prepayment: '1 месяц',
    deposit: 0,
    commission: 0,
  });
  assert.doesNotMatch(
    JSON.stringify([card, doc]),
    /rentalPartnerBonusPercent|rental_payment|organization_kind/,
  );
});

test('public seller labels omit internal roles in recent cards, showcase and search', async () => {
  const row = {
    id: 'private-role',
    seller_type: 'admin',
    attributes: {},
    address: '',
    locality: '',
    category: 'room',
    deal_type: 'sale',
  } as PublicRow;
  const db = {
    rows: async (sql: string) =>
      sql.includes('candidate.listing_id')
        ? [{ listing_id: row.id, photo_ids: ['cover'], paidPlacement: null }]
        : [row],
  };
  const search = new Search(
    db as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {
      attach: async (rows: unknown[]) => rows,
    } as unknown as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const feed = await search.recentWithPhotos();
  assert.equal(feed.items[0]?.seller_type, 'other');
  assert.equal(feed.showcase?.[0]?.seller_type, 'other');
  assert.equal((await search.cards([row]))[0]?.seller_type, 'other');
  assert.doesNotMatch(JSON.stringify(feed), /admin/);
  assert.equal(documentOf(row).seller_type, 'admin');
  assert.ok(
    indexQuery(searchSchema.parse({ sellerType: 'admin' })).bool.filter.some(
      (item) => JSON.stringify(item) === '{"term":{"seller_type":"admin"}}',
    ),
  );
});

test('long rental duration applies separately from prepayment in the index and live SQL', async () => {
  const choice = 'year_or_longer';
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const input of [
      { longRentDuration: choice },
      { longRentDuration: choice, dealType: 'sale' },
      { longRentDuration: choice, dealType: 'short_rent' },
      { longRentDuration: 'month', dealType: 'long_rent' },
    ])
      assert.equal(schema.safeParse(input).success, false);
    for (const category of ['parking', 'land', 'commercial'])
      assert.equal(
        schema.parse({
          category,
          longRentDuration: choice,
          dealType: 'long_rent',
        }).longRentDuration,
        choice,
      );
    assert.equal(
      schema.parse({ longRentDuration: choice, dealType: 'long_rent' })
        .longRentDuration,
      choice,
    );
  }
  const input = searchWithoutCursorSchema.parse({
    dealType: 'long_rent',
    category: 'room',
    longRentDuration: choice,
    prepayment: '1 месяц',
  });
  const { bool } = indexQuery(input);
  assert.ok(
    bool.filter.some((item) =>
      JSON.stringify(item).includes('"long_rent_duration":"year_or_longer"'),
    ),
  );
  assert.ok(
    bool.filter.some((item) =>
      JSON.stringify(item).includes('"prepayment":"1 месяц"'),
    ),
  );

  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await search.eligible(['fixture-id'], input, 'marker');
  assert.match(calls[0]!.sql, /FROM public_search_listings/);
  assert.match(calls[0]!.sql, /terms->>'longRentDuration'=\$6/);
  assert.deepEqual(calls[0]!.values, [
    ['fixture-id'],
    'room',
    'long_rent',
    '1 месяц',
    [
      'land',
      'commercial',
      'parking',
      'apartment',
      'room',
      'aparthotel',
      'new_build',
      'secondary',
      'house',
      'townhouse',
    ],
    choice,
  ]);
  assert.deepEqual(listingMapping.mappings.properties.long_rent_duration, {
    type: 'keyword',
  });
});

test('room filters preserve the old count while matching explicit totals, area and offered counts', async () => {
  const definition = {
    category: 'room',
    dealType: 'long_rent',
    attributes: {
      rooms_in_apartment: { in: [4, 2, 4] },
      rooms_for_rent: { min: 1, max: 2 },
      room_area: { min: 12.5 },
      rooms: { max: 2 },
    },
  };
  const input = searchWithoutCursorSchema.parse(definition);
  assert.deepEqual(input.attributes.rooms_in_apartment, { in: [2, 4] });
  const { bool } = indexQuery(input);
  assert.ok(
    bool.filter.some((item) => {
      const text = JSON.stringify(item);
      return (
        text.includes('rooms_in_apartment') &&
        text.includes('"attributes.number":[2,4]')
      );
    }),
  );
  assert.match(JSON.stringify(bool), /"attributes.code":"room_area"/);
  assert.match(JSON.stringify(bool), /"attributes.code":"rooms_for_rent"/);
  assert.match(JSON.stringify(bool), /"attributes.code":"rooms"/);
  for (const invalid of [
    { ...definition, category: 'apartment' },
    { ...definition, dealType: 'sale' },
    { ...definition, attributes: { rooms_in_apartment: { in: [1], min: 1 } } },
    { ...definition, attributes: { rooms_in_apartment: { in: [1.5] } } },
    { ...definition, attributes: { rooms_for_rent: { min: 0 } } },
    { ...definition, attributes: { room_area: {} } },
    { ...definition, attributes: { rooms: { in: [1, 2] } } },
  ])
    assert.equal(searchSchema.safeParse(invalid).success, false);
  assert.equal(
    searchSchema.safeParse({
      category: 'room',
      attributes: { room_area: { max: 20 } },
    }).success,
    true,
  );

  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await search.eligible(['fixture-id'], input, 'marker');
  assert.match(calls[0]!.sql, /jsonb_typeof\(attributes->\$4::text\)='number'/);
  assert.match(calls[0]!.sql, /=ANY\(\$5::numeric\[\]\)/);
  assert.deepEqual(calls[0]!.values, [
    ['fixture-id'],
    'room',
    'long_rent',
    'rooms_in_apartment',
    [2, 4],
    'rooms_for_rent',
    1,
    2,
    'room_area',
    12.5,
    'rooms',
    2,
  ]);
});

test('country-house filters keep typed amenities and explicit use within home categories', () => {
  const attributes = {
    bathhouse: false,
    swimming_pool: true,
    terrace: true,
    country_house_use: 'permanent',
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const category of ['house', 'townhouse']) {
      assert.deepEqual(
        schema.parse({ category, attributes }).attributes,
        attributes,
      );
    }
    for (const category of [undefined, 'apartment', 'land', 'commercial']) {
      assert.equal(schema.safeParse({ category, attributes }).success, false);
    }
    for (const invalid of [
      { bathhouse: 'false' },
      { swimming_pool: null },
      { terrace: { min: 1 } },
      { country_house_use: 'unknown' },
    ]) {
      assert.equal(
        schema.safeParse({ category: 'house', attributes: invalid }).success,
        false,
      );
    }
    const metadata = z.toJSONSchema(schema, { io: 'input' }).properties
      ?.attributes;
    assert.ok(metadata && typeof metadata === 'object');
    const use = metadata.properties?.country_house_use;
    const bathhouse = metadata.properties?.bathhouse;
    assert.ok(use && typeof use === 'object');
    assert.ok(bathhouse && typeof bathhouse === 'object');
    assert.deepEqual(use.enum, ['seasonal', 'permanent']);
    assert.equal(bathhouse.type, 'boolean');
  }
  const { bool } = indexQuery(
    searchSchema.parse({ category: 'townhouse', attributes }),
  );
  assert.ok(
    bool.filter.some(
      (item) => JSON.stringify(item) === '{"term":{"category":"townhouse"}}',
    ),
  );
  const query = JSON.stringify(bool);
  assert.match(
    query,
    /"attributes.code":"bathhouse".*?"attributes.boolean":false/,
  );
  assert.match(
    query,
    /"attributes.code":"country_house_use".*?"attributes.keyword":"permanent"/,
  );

  const property = {
    id: 'existing-house',
    title: 'Дом',
    description: '',
    address: 'Тестовый адрес',
    category: 'house',
    deal_type: 'sale',
    price: 100,
    price_per_m2: null,
    locality: 'Тестовый населённый пункт',
    district: '',
    published_at: new Date(),
    seller_type: 'owner',
    source_type: 'direct',
    longitude: 37,
    latitude: 55,
    attributes: { bathhouse: false, swimming_pool: null },
  } as PublicRow;
  assert.deepEqual(documentOf(property).attributes, [
    { code: 'bathhouse', boolean: false },
  ]);
  assert.deepEqual(documentOf({ ...property, attributes: {} }).attributes, []);
});

test('country detail filters describe typed values and their exact categories', () => {
  const attributes = {
    country_house_material: 'brick',
    country_heating_type: 'none',
    country_bedroom_count: { min: 2, max: 4 },
    country_indoor_bathroom: false,
    garage_on_site: false,
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const category of ['house', 'townhouse']) {
      assert.deepEqual(
        schema.parse({ category, attributes }).attributes,
        attributes,
      );
    }
    for (const category of [undefined, 'apartment', 'land', 'commercial']) {
      assert.equal(schema.safeParse({ category, attributes }).success, false);
    }
    for (const count of [{}, { max: 0 }, { min: 1.5 }, { min: 4, max: 3 }]) {
      assert.equal(
        schema.safeParse({
          category: 'house',
          attributes: { country_bedroom_count: count },
        }).success,
        false,
      );
    }
    for (const category of ['house', 'townhouse', 'land']) {
      const gas = { country_gas_source: 'connection_possible' };
      assert.deepEqual(
        schema.parse({ category, attributes: gas }).attributes,
        gas,
      );
    }
    for (const [category, source] of [
      [undefined, 'connected'],
      ['commercial', 'connected'],
      ['land', 'unknown'],
    ]) {
      assert.equal(
        schema.safeParse({
          category,
          attributes: { country_gas_source: source },
        }).success,
        false,
      );
    }
    assert.equal(
      schema.safeParse({
        category: 'house',
        attributes: { country_indoor_bathroom: 'false' },
      }).success,
      false,
    );
    const request = z.toJSONSchema(schema, { io: 'input' });
    const metadata = request.properties?.attributes;
    assert.ok(metadata && typeof metadata === 'object');
    assert.match(
      JSON.stringify(metadata.properties?.country_house_material),
      /"brick"/,
    );
    assert.match(
      JSON.stringify(metadata.properties?.country_heating_type),
      /"none"/,
    );
    assert.match(
      JSON.stringify(metadata.properties?.country_gas_source),
      /"gasholder"/,
    );
    assert.match(
      JSON.stringify(metadata.properties?.country_bedroom_count),
      /"type":"integer"/,
    );
    assert.match(
      JSON.stringify(metadata.properties?.garage_on_site),
      /"type":"boolean"/,
    );
    assert.match(
      JSON.stringify(request.allOf),
      /"required":\["country_gas_source"\].*"enum":\["house","townhouse","land"\]/,
    );
  }
  const query = JSON.stringify(
    indexQuery(searchSchema.parse({ category: 'house', attributes })),
  );
  assert.match(
    query,
    /"attributes.code":"country_bedroom_count".*?"gte":2,"lte":4/,
  );
  assert.match(
    query,
    /"attributes.code":"country_indoor_bathroom".*?"attributes.boolean":false/,
  );
  assert.match(
    query,
    /"attributes.code":"garage_on_site".*?"attributes.boolean":false/,
  );
});

test('country materials and heating accept exact strings or canonical selections', async () => {
  const attributes = {
    country_house_material: { in: ['wood', 'brick', 'wood'] },
    country_heating_type: { in: ['stove', 'autonomous_gas'] },
  };
  const normalized = {
    country_house_material: { in: ['brick', 'wood'] },
    country_heating_type: { in: ['autonomous_gas', 'stove'] },
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const category of ['house', 'townhouse']) {
      assert.deepEqual(
        schema.parse({ category, attributes }).attributes,
        normalized,
      );
    }
    for (const category of [undefined, 'land', 'commercial', 'apartment']) {
      assert.equal(schema.safeParse({ category, attributes }).success, false);
    }
    assert.deepEqual(
      schema.parse({
        category: 'house',
        attributes: {
          country_house_material: 'brick',
          country_heating_type: 'none',
        },
      }).attributes,
      { country_house_material: 'brick', country_heating_type: 'none' },
    );
    for (const invalid of [
      { country_house_material: { in: [] } },
      { country_house_material: { in: Array(9).fill('wood') } },
      { country_heating_type: { in: ['brick', 'stove'] } },
      { country_heating_type: { in: ['stove', 1] } },
      { land_status: { in: ['ДНП', 'ИЖС'] } },
    ]) {
      assert.equal(
        schema.safeParse({ category: 'house', attributes: invalid }).success,
        false,
      );
    }
    const schemaJson = z.toJSONSchema(schema, { io: 'input' }).properties
      ?.attributes;
    assert.ok(schemaJson && typeof schemaJson === 'object');
    assert.match(
      JSON.stringify(schemaJson.properties?.country_house_material),
      /"enum":\["brick".*"minItems":1,"maxItems":8/,
    );
    assert.match(
      JSON.stringify(schemaJson.properties?.country_heating_type),
      /"enum":\["central_gas".*"minItems":1,"maxItems":9/,
    );
  }
  const parking = {
    category: 'parking',
    attributes: { parking_unit_type: { in: Array(4).fill('garage') } },
  };
  assert.equal(searchSchema.safeParse(parking).success, false);

  const input = searchSchema.parse({ category: 'house', attributes });
  const indexFilters = indexQuery(input).bool.filter.map((filter) =>
    JSON.stringify(filter),
  );
  assert.ok(
    indexFilters.some((filter) =>
      /country_house_material.*"attributes.keyword":\["brick","wood"\]/.test(
        filter,
      ),
    ),
  );
  assert.ok(
    indexFilters.some((filter) =>
      /country_heating_type.*"attributes.keyword":\["autonomous_gas","stove"\]/.test(
        filter,
      ),
    ),
  );

  const calls: { sql: string; args: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, args: unknown[]) => {
        calls.push({ sql, args });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await search.eligible(['fixture-id'], input);
  await search.eligible(['fixture-id'], input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, args } of calls) {
    assert.match(
      sql,
      /jsonb_typeof\(attributes->\$3::text\)='string' AND \(attributes->>\$3\)=ANY\(\$4::text\[\]\)/,
    );
    assert.match(
      sql,
      /jsonb_typeof\(attributes->\$5::text\)='string' AND \(attributes->>\$5\)=ANY\(\$6::text\[\]\)/,
    );
    assert.deepEqual(args.slice(2), [
      'country_house_material',
      ['brick', 'wood'],
      'country_heating_type',
      ['autonomous_gas', 'stove'],
    ]);
  }
});

test('country-house filters use exact JSON types when rechecking list and map candidates', async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const input = searchSchema.parse({
    category: 'house',
    attributes: {
      bathhouse: false,
      swimming_pool: true,
      terrace: true,
      country_house_use: 'seasonal',
      country_indoor_bathroom: false,
      country_bedroom_count: { min: 2, max: 4 },
      country_gas_source: 'none',
    },
  });
  await search.eligible(['fixture-id'], input);
  await search.eligible(['fixture-id'], input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, values } of calls) {
    assert.match(sql, /FROM public_search_listings/);
    assert.match(sql, /category=\$2/);
    assert.match(sql, /\(attributes->\$3::text\)=\$4::jsonb/);
    assert.match(sql, /\(attributes->\$9::text\)=\$10::jsonb/);
    assert.match(sql, /jsonb_typeof\(attributes->\$13::text\)='number'/);
    assert.match(
      sql,
      /trunc\(CASE WHEN jsonb_typeof\(attributes->\$13::text\)='number'/,
    );
    assert.deepEqual(values, [
      ['fixture-id'],
      'house',
      'bathhouse',
      'false',
      'swimming_pool',
      'true',
      'terrace',
      'true',
      'country_house_use',
      '"seasonal"',
      'country_indoor_bathroom',
      'false',
      'country_bedroom_count',
      2,
      4,
      'country_gas_source',
      '"none"',
    ]);
  }
});

test('parking filters accept independent exact and multi-value facets and preserve explicit booleans', () => {
  const attributes = {
    parking_unit_type: { in: ['parking_space', 'garage', 'garage'] },
    parking_facility_type: 'underground',
    parking_status: { in: ['cooperative', 'owned'] },
    electricity: false,
    water_supply: true,
    fire_suppression: false,
  };
  const definition = { category: 'parking', attributes };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const dealType of ['sale', 'long_rent'])
      assert.deepEqual(
        schema.parse({ ...definition, dealType }).attributes.parking_unit_type,
        {
          in: ['garage', 'parking_space'],
        },
      );
    for (const invalid of [
      { ...definition, category: 'house' },
      { ...definition, category: undefined },
      { category: 'parking', attributes: { parking_status: { in: [] } } },
      { category: 'parking', attributes: { parking_status: 'wrong' } },
      {
        category: 'parking',
        attributes: { parking_status: { in: ['wrong'] } },
      },
      { category: 'parking', attributes: { parking_status: { in: [3] } } },
      {
        category: 'parking',
        attributes: { parking_status: { in: ['owned'], min: 1 } },
      },
      { category: 'parking', attributes: { fire_suppression: 'false' } },
    ])
      assert.equal(schema.safeParse(invalid).success, false);

    const metadata = z.toJSONSchema(schema, { io: 'input' }).properties
      ?.attributes;
    assert.ok(metadata && typeof metadata === 'object');
    const parkingStatus = metadata.properties?.parking_status;
    assert.ok(parkingStatus && typeof parkingStatus === 'object');
    assert.match(
      JSON.stringify(parkingStatus.anyOf),
      /"enum":\["owned","cooperative","negotiable"\]/,
    );
    assert.match(JSON.stringify(parkingStatus.anyOf), /"in":\{/);
  }
  const old = { parking: 'Наземная', electricity: true };
  assert.deepEqual(
    searchSchema.parse({ category: 'house', attributes: old }).attributes,
    old,
  );
  assert.doesNotThrow(() =>
    validateParkingAttributes('parking', {
      parking_unit_type: 'box',
      fire_suppression: false,
    }),
  );
  assert.throws(
    () => validateParkingAttributes('house', { parking_status: 'owned' }),
    /Invalid attribute: parking_status/,
  );
  assert.throws(
    () =>
      validateParkingAttributes('parking', {
        parking_status: { in: ['owned'] },
      }),
    /Invalid attribute: parking_status/,
  );

  const { bool } = indexQuery(searchSchema.parse(definition));
  const terms = bool.filter.map((item) => JSON.stringify(item));
  assert.ok(
    terms.some(
      (item) =>
        item.includes('"attributes.code":"parking_unit_type"') &&
        item.includes('"attributes.keyword":["garage","parking_space"]'),
    ),
  );
  assert.ok(
    terms.some(
      (item) =>
        item.includes('"attributes.code":"parking_status"') &&
        item.includes('"attributes.keyword":["cooperative","owned"]'),
    ),
  );
  assert.ok(
    terms.some(
      (item) =>
        item.includes('"attributes.code":"fire_suppression"') &&
        item.includes('"attributes.boolean":false'),
    ),
  );
  assert.equal(
    terms.filter((item) => item.includes('"attributes.code":"parking_')).length,
    3,
  );
});

test('parking filters recheck available rows with exact JSON and independent text ANY predicates', async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const input = searchSchema.parse({
    category: 'parking',
    dealType: 'long_rent',
    attributes: {
      parking_unit_type: { in: ['parking_space', 'garage'] },
      parking_facility_type: 'underground',
      parking_status: { in: ['owned', 'negotiable'] },
      fire_suppression: false,
    },
  });
  await search.eligible(['fixture-id'], input);
  await search.eligible(['fixture-id'], input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, values } of calls) {
    assert.match(sql, /FROM public_search_listings/);
    assert.match(
      sql,
      /jsonb_typeof\(attributes->\$4::text\)='string' AND \(attributes->>\$4\)=ANY\(\$5::text\[\]\)/,
    );
    assert.match(
      sql,
      /jsonb_typeof\(attributes->\$8::text\)='string' AND \(attributes->>\$8\)=ANY\(\$9::text\[\]\)/,
    );
    assert.match(sql, /\(attributes->\$10::text\)=\$11::jsonb/);
    assert.deepEqual(values, [
      ['fixture-id'],
      'parking',
      'long_rent',
      'parking_unit_type',
      ['garage', 'parking_space'],
      'parking_facility_type',
      '"underground"',
      'parking_status',
      ['negotiable', 'owned'],
      'fire_suppression',
      'false',
    ]);
  }
});

test('commercial office filters keep exact codes, ordered choices and explicit booleans', async () => {
  const attributes = {
    commercial_building_use: {
      in: ['office_building', 'business_center', 'business_center'],
    },
    commercial_access: { in: ['passes', 'open'] },
    commercial_has_parking: false,
    furniture: false,
    commercial_finish: 'Офисная отделка',
  };
  const expected = {
    ...attributes,
    commercial_building_use: { in: ['business_center', 'office_building'] },
    commercial_access: { in: ['open', 'passes'] },
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    assert.deepEqual(
      schema.parse({ category: 'commercial', attributes }).attributes,
      expected,
    );
    for (const category of [undefined, 'apartment', 'parking']) {
      assert.equal(schema.safeParse({ category, attributes }).success, false);
    }
    for (const invalid of [
      { commercial_building_use: { in: [] } },
      { commercial_access: { in: ['open', 'passes', 'open'] } },
      { commercial_access: 'restricted' },
      { commercial_has_parking: 'false' },
      { furniture: 'false' },
    ]) {
      assert.equal(
        schema.safeParse({ category: 'commercial', attributes: invalid })
          .success,
        false,
      );
    }
    const singles = {
      commercial_building_use: 'mansion',
      commercial_access: 'passes',
      commercial_finish: 'Требуется ремонт',
    };
    assert.deepEqual(
      schema.parse({ category: 'commercial', attributes: singles }).attributes,
      singles,
    );
    assert.deepEqual(
      schema.parse({ category: 'apartment', attributes: { furniture: true } })
        .attributes,
      { furniture: true },
    );
    const json = z.toJSONSchema(schema, { io: 'input' });
    const filters = json.properties?.attributes;
    assert.ok(filters && typeof filters === 'object');
    assert.match(
      JSON.stringify(filters.properties?.commercial_building_use),
      /"enum":\["business_center".*"street_retail".*"maxItems":11/,
    );
    assert.match(
      JSON.stringify(filters.properties?.commercial_access),
      /"enum":\["open","passes"\].*"maxItems":2/,
    );
    assert.match(
      JSON.stringify(filters.properties?.commercial_has_parking),
      /"type":"boolean"/,
    );
    assert.match(
      JSON.stringify(json.allOf),
      /"enum":\["commercial"\].*"furniture":\{"type":"boolean"\}/,
    );
  }

  const input = searchSchema.parse({ category: 'commercial', attributes });
  const indexed = JSON.stringify(indexQuery(input));
  assert.match(
    indexed,
    /commercial_building_use.*"attributes.keyword":\["business_center","office_building"\]/,
  );
  assert.match(
    indexed,
    /commercial_access.*"attributes.keyword":\["open","passes"\]/,
  );
  assert.match(indexed, /commercial_has_parking.*"attributes.boolean":false/);
  assert.match(indexed, /furniture.*"attributes.boolean":false/);

  const calls: { sql: string; args: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, args: unknown[]) => {
        calls.push({ sql, args });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await search.eligible(['fixture-id'], input);
  await search.eligible(['fixture-id'], input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, args } of calls) {
    assert.match(
      sql,
      /jsonb_typeof\(attributes->\$3::text\)='string' AND \(attributes->>\$3\)=ANY\(\$4::text\[\]\)/,
    );
    assert.match(sql, /\(attributes->\$7::text\)=\$8::jsonb/);
    assert.match(sql, /\(attributes->\$9::text\)=\$10::jsonb/);
    assert.deepEqual(args.slice(2), [
      'commercial_building_use',
      ['business_center', 'office_building'],
      'commercial_access',
      ['open', 'passes'],
      'commercial_has_parking',
      'false',
      'furniture',
      'false',
      'commercial_finish',
      'Офисная отделка',
    ]);
  }
});

test('annual commercial rent keeps its own scope and exact monthly index bounds', () => {
  const definition = {
    category: 'commercial',
    dealType: 'long_rent',
    commercialRentPricePerM2Year: { min: 18_000, max: 24_001 },
    price: { max: 190_000 },
    pricePerM2: { min: 1_000 },
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const invalid of [
      { ...definition, category: undefined },
      { ...definition, category: 'parking' },
      { ...definition, dealType: 'sale' },
      { ...definition, dealType: 'short_rent' },
      { ...definition, commercialRentPricePerM2Year: {} },
      { ...definition, commercialRentPricePerM2Year: { min: -1 } },
      { ...definition, commercialRentPricePerM2Year: { max: Infinity } },
      { ...definition, commercialRentPricePerM2Year: { min: 200, max: 100 } },
    ])
      assert.equal(schema.safeParse(invalid).success, false);
    assert.ok(
      schema.safeParse({
        ...definition,
        commercialRentPricePerM2Year: { max: 0 },
      }).success,
    );
    const request = z.toJSONSchema(schema, { io: 'input' });
    assert.match(
      JSON.stringify(request.allOf),
      /"required":\["category","dealType"\],"properties":\{"category":\{"enum":\["commercial"\]\},"dealType":\{"enum":\["long_rent"\]\}/,
    );
    const declared = request.properties?.commercialRentPricePerM2Year;
    assert.ok(declared && typeof declared === 'object');
    assert.deepEqual(declared.anyOf, [
      { required: ['min'] },
      { required: ['max'] },
    ]);
  }
  const input = searchSchema.parse(definition);
  assert.deepEqual(input.commercialRentPricePerM2Year, {
    min: 18_000,
    max: 24_001,
  });
  const { bool } = indexQuery(input);
  assert.ok(
    bool.filter.some(
      (item) => JSON.stringify(item) === '{"range":{"price":{"lte":190000}}}',
    ),
  );
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) === '{"range":{"price_per_m2":{"gte":1000}}}',
    ),
  );
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        JSON.stringify({
          range: { price_per_m2: { gte: 1_500, lte: 24_001 / 12 } },
        }),
    ),
  );
  const exclusions = bool.filter.find((item) =>
    JSON.stringify(item).includes('must_not'),
  );
  assert.match(
    JSON.stringify(exclusions),
    /"attributes.code":"commercial_property_type".*?"attributes.keyword":"Коворкинг"/,
  );
  const legacyQuery = indexQuery(
    searchSchema.parse({
      category: 'commercial',
      dealType: 'sale',
      pricePerM2: { max: 80_000 },
    }),
  );
  assert.doesNotMatch(JSON.stringify(legacyQuery), /Коворкинг/);
  assert.match(JSON.stringify(legacyQuery), /"price_per_m2":\{"lte":80000\}/);
});

test('live list and map compare annual rent to the stored monthly amount and exclude explicit coworking only', async () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const input = searchWithoutCursorSchema.parse({
    category: 'commercial',
    dealType: 'long_rent',
    price: { min: 50_000 },
    pricePerM2: { max: 3_000 },
    commercialRentPricePerM2Year: { min: 18_000, max: 24_001 },
  });
  await search.eligible(['fixture-id'], input);
  await search.eligible(['fixture-id'], input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, values } of calls) {
    assert.match(
      sql,
      /price>=\$4 AND price_per_m2<=\$5 AND price_per_m2>=\$6 AND price_per_m2<=\$7/,
    );
    assert.match(
      sql,
      /\(attributes->>'commercial_property_type'\) IS DISTINCT FROM \$8/,
    );
    assert.deepEqual(values, [
      ['fixture-id'],
      'commercial',
      'long_rent',
      50_000,
      3_000,
      1_500,
      24_001 / 12,
      'Коворкинг',
    ]);
  }
});

test('new-build completion alternatives keep finish and exact rooms independent', async () => {
  const definition = {
    categoryGroup: 'apartments_for_sale',
    dealType: 'sale',
    newBuildCompletion: {
      completed: true,
      years: [2027, 2027],
      fromYear: 2029,
    },
    newBuildFinishes: ['fine', 'none'],
    attributes: { rooms: { min: 0, max: 0 } },
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    assert.equal(
      schema.safeParse({
        ...definition,
        categoryGroup: undefined,
        category: 'new_build',
      }).success,
      true,
    );
    for (const invalid of [
      { ...definition, dealType: 'long_rent' },
      { ...definition, categoryGroup: undefined, category: 'secondary' },
      { ...definition, categoryGroup: undefined },
      { ...definition, newBuildCompletion: {} },
      { ...definition, newBuildFinishes: ['unknown'] },
    ])
      assert.equal(schema.safeParse(invalid).success, false);
  }
  const input = searchWithoutCursorSchema.parse(definition);
  assert.deepEqual(input.newBuildCompletion?.years, [2027]);
  const completion = { term: { new_build_completion_status: 'completed' } };
  const { bool } = indexQuery(input);
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        JSON.stringify({
          bool: {
            should: [
              completion,
              {
                bool: {
                  should: [
                    { terms: { new_build_completion_year: [2027] } },
                    { range: { new_build_completion_year: { gte: 2029 } } },
                  ],
                  minimum_should_match: 1,
                  must_not: [completion],
                },
              },
            ],
            minimum_should_match: 1,
          },
        }),
    ),
  );
  assert.ok(
    bool.filter.some((item) =>
      JSON.stringify(item).includes('"new_build_finish":["fine","none"]'),
    ),
  );
  assert.ok(
    bool.filter.some((item) => {
      const filter = JSON.stringify(item);
      return (
        filter.includes('"attributes.code":"rooms"') &&
        filter.includes('"gte":0,"lte":0')
      );
    }),
  );

  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await search.eligible(['fixture-id'], input, 'marker');
  assert.match(
    calls[0]!.sql,
    /facts.finish=ANY\(\$4::text\[\]\) AND \(facts.completion_status='completed' OR \(facts.completion_status IS DISTINCT FROM 'completed' AND \(facts.completion_year=ANY\(\$5::int\[\]\) OR facts.completion_year>=\$6\)\)\)/,
  );
  assert.deepEqual(calls[0]!.values, [
    ['fixture-id'],
    'sale',
    ['apartment', 'new_build', 'secondary'],
    ['fine', 'none'],
    [2027],
    2029,
    'rooms',
    0,
    0,
  ]);
});

test('new-build contracts are ORed independently of the sale type and finish in index and live search', async () => {
  const definition = {
    categoryGroup: 'apartments_for_sale',
    dealType: 'sale',
    newBuildSaleContracts: ['housing_cooperative', 'assignment', 'assignment'],
    newBuildFinishes: ['fine'],
    saleType: 'direct',
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    assert.deepEqual(schema.parse(definition).newBuildSaleContracts, [
      'assignment',
      'housing_cooperative',
    ]);
    assert.ok(
      schema.safeParse({
        dealType: 'sale',
        category: 'new_build',
        newBuildSaleContracts: ['participation', 'preliminary', 'investment'],
      }).success,
    );
    for (const invalid of [
      { ...definition, dealType: 'long_rent' },
      { ...definition, categoryGroup: undefined, category: 'secondary' },
      { ...definition, categoryGroup: undefined },
      { ...definition, newBuildSaleContracts: [] },
      { ...definition, newBuildSaleContracts: ['alternative'] },
    ])
      assert.equal(schema.safeParse(invalid).success, false);
  }
  const input = searchWithoutCursorSchema.parse(definition);
  const { bool } = indexQuery(input);
  assert.ok(
    bool.filter.some(
      (item) =>
        JSON.stringify(item) ===
        '{"terms":{"new_build_sale_contract":["assignment","housing_cooperative"]}}',
    ),
  );
  assert.ok(
    bool.filter.some(
      (item) => JSON.stringify(item) === '{"term":{"sale_type":"direct"}}',
    ),
  );
  assert.deepEqual(listingMapping.mappings.properties.new_build_sale_contract, {
    type: 'keyword',
  });

  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await search.eligible(['fixture-id'], input);
  await search.eligible(['fixture-id'], input, 'marker');
  for (const { sql, values } of calls) {
    assert.match(sql, /l.terms->>'saleType'=\$4/);
    assert.match(
      sql,
      /FROM listing_new_build_facts facts WHERE facts.listing_id=v.id AND facts.finish=ANY\(\$5::text\[\]\) AND facts.sale_contract=ANY\(\$6::text\[\]\)/,
    );
    assert.deepEqual(values, [
      ['fixture-id'],
      'sale',
      ['apartment', 'new_build', 'secondary'],
      'direct',
      ['fine'],
      ['assignment', 'housing_cooperative'],
    ]);
  }
});

test('public new-build facts retain explicit finish without deriving a year or erasing legacy rooms', () => {
  assert.deepEqual(
    newBuildFactsOf({
      new_build_finish: 'pre_fine',
      new_build_completion_quarter: 3,
    }),
    { finish: 'pre_fine' },
  );
  assert.equal(
    newBuildFactsOf({ new_build_completion_status: 'unknown' }),
    undefined,
  );
  assert.deepEqual(newBuildFactsOf({ new_build_sale_contract: 'assignment' }), {
    saleContract: 'assignment',
  });
  assert.equal(
    newBuildFactsOf({ new_build_sale_contract: 'direct' }),
    undefined,
  );
  assert.deepEqual(
    publicNewBuildAttributes({
      rooms: 0,
      room_area: 16.25,
      building_year: 2024,
      new_build_completion_year: 2027,
      new_build_finish: 'fine',
      new_build_sale_contract: 'participation',
    }),
    { rooms: 0, room_area: 16.25, building_year: 2024 },
  );
});

test('live list and map room layout filters use the same property details as the index', async () => {
  const marker = { price: 100, longitude: 37, latitude: 55 };
  const candidates = [
    {
      id: 'mixed',
      category: 'apartment',
      rooms: 2,
      layouts: ['isolated', 'passage'],
    },
    {
      id: 'isolated',
      category: 'apartment',
      rooms: 2,
      layouts: ['isolated', 'isolated'],
    },
    {
      id: 'incomplete',
      category: 'apartment',
      rooms: 2,
      layouts: ['isolated'],
    },
    { id: 'single', category: 'room', rooms: undefined, layouts: ['isolated'] },
    {
      id: 'pair',
      category: 'room',
      rooms: undefined,
      layouts: ['isolated', 'isolated'],
    },
    {
      id: 'mixedPair',
      category: 'room',
      rooms: undefined,
      layouts: ['passage', 'isolated'],
    },
  ].map(({ id, category, rooms, layouts }) => ({
    ...marker,
    id,
    category,
    attributes: {
      rooms,
      room_details: JSON.stringify(layouts.map((layout) => ({ layout }))),
    },
  }));
  const search = new Search(
    {
      rows: async (sql: string) => {
        // The narrow marker projection must fetch the attributes only for this filter.
        if (sql.includes('ORDER BY id')) {
          assert.match(sql, /category/);
          assert.match(sql, /room_details/);
        }
        return candidates;
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const ids = candidates.map(({ id }) => id);
  for (const [layout, expected] of [
    ['Есть проходные', ['mixed', 'mixedPair']],
    ['Все изолированные', ['isolated', 'single', 'pair']],
  ] as const) {
    const input = searchSchema.parse({ attributes: { room_layout: layout } });
    assert.deepEqual(
      (await search.eligible(ids, input)).map(({ id }) => id),
      expected,
    );
    assert.deepEqual(
      await search.eligible(ids, input, 'marker'),
      expected.map((id) => ({ id, ...marker })),
    );
  }
});

test('search filters expired hits before computing pages and facets', () => {
  const { bool } = indexQuery(searchSchema.parse({}));
  assert.ok(
    bool.filter.some(
      (clause) =>
        JSON.stringify(clause) ===
        JSON.stringify({ range: { published_at: { gt: 'now-720h' } } }),
    ),
  );
});

test('saved-search matching waits for a successful refresh and a newer indexing job stays queued', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const row: PublicRow = {
    id,
    title: 'Офис',
    description: '',
    price: 100,
    price_per_m2: null,
    deal_type: 'sale',
    category: 'office',
    address: 'Москва',
    locality: 'Москва',
    district: 'Центр',
    longitude: 37,
    latitude: 55,
    attributes: {},
    published_at: new Date(),
    seller_type: 'owner',
    source_type: 'direct',
  };
  const input = searchSchema.parse({ q: 'Квартира' });
  let queued: string | null = '41';
  let indexedTitle = 'Квартира';
  let pendingTitle = indexedTitle;
  let phase: 'transport' | 'shard' | 'concurrent' | 'final' = 'transport';
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith('DELETE FROM search_jobs')) {
          const revision = Array.isArray(values[1]) ? values[1][0] : values[1];
          if (queued === revision) queued = null;
          return [];
        }
        if (sql.includes('FROM search_jobs'))
          return queued ? [{ listing_id: id, revision: queued }] : [];
        assert.match(sql, /FROM public_search_listings/);
        return [row];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {
      alias: 'test',
      write: async (_id: string, _version: string, doc: { title: string }) => {
        pendingTitle = doc.title;
      },
      request: async (path: string) => {
        if (path === '/test/_search')
          return {
            hits: {
              hits: [
                {
                  _id: id,
                  matched_queries:
                    indexedTitle === input.q ? ['saved_search_match'] : [],
                },
              ],
            },
          };
        assert.equal(path, '/test/_refresh');
        assert.deepEqual(await search.savedSearchMatches(input, [id]), {
          matched: [],
          waiting: [id],
        });
        if (phase === 'transport') throw new Error('Refresh connection lost');
        if (phase === 'shard') return { _shards: { failed: 1 } };
        indexedTitle = pendingTitle;
        if (phase === 'concurrent') queued = '42';
        return { _shards: { failed: 0 } };
      },
    } as unknown as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  await assert.rejects(search.sync(), /Refresh connection lost/);
  assert.equal(queued, '41');
  phase = 'shard';
  await assert.rejects(search.sync(), /Search index refresh failed/);
  assert.equal(queued, '41');
  phase = 'concurrent';
  assert.equal(await search.sync(), 1);
  assert.equal(queued, '42');
  phase = 'final';
  assert.equal(await search.sync(), 1);
  assert.equal(queued, null);
  assert.deepEqual(await search.savedSearchMatches(input, [id]), {
    matched: [],
    waiting: [],
  });
});

test('ordinary lists accept unlocated offers but spatial queries require a point', () => {
  const recent = { range: { published_at: { gt: 'now-720h' } } };
  for (const body of [{}, { q: 'Склад' }]) {
    const { filter } = indexQuery(searchSchema.parse(body)).bool;
    // Deletion tombstones do not have a publication date.
    assert.deepEqual(filter, [recent]);
  }
  const bounds = [37.4, 55.6, 37.8, 55.9];
  const { filter } = indexQuery(searchSchema.parse({ bounds })).bool;
  assert.deepEqual(filter, [
    recent,
    {
      geo_bounding_box: {
        location: {
          top_left: { lon: 37.4, lat: 55.9 },
          bottom_right: { lon: 37.8, lat: 55.6 },
        },
      },
    },
  ]);
});

test('public index projection excludes identities and arbitrary private attributes', () => {
  const listing = {
    id: 'x',
    title: 'Квартира',
    description: '',
    address: 'Москва, набережная Шелепихинская, 34',
    category: 'apartment',
    deal_type: 'sale',
    price: 100,
    price_per_m2: 2,
    locality: 'Москва',
    district: 'Центр',
    published_at: new Date(),
    seller_type: 'owner',
    source_type: 'direct',
    longitude: 37,
    latitude: 55,
    attributes: {
      area: 50,
      rooms: 2,
      metro_walk_minutes: 7,
      refrigerator: false,
      balcony: true,
      balcony_count: 2,
      loggia: false,
      loggia_count: 0,
      room_details: '[{"layout":"isolated"},{"layout":"passage"}]',
      private_note: 'secret',
      online_viewing: true,
    },
    seller_id: 'secret',
  } as PublicRow;
  const doc = documentOf(listing);
  assert.deepEqual(doc.location, { lon: 37, lat: 55 });
  const unlocated = documentOf({ ...listing, longitude: null, latitude: null });
  assert.equal(Object.hasOwn(unlocated, 'location'), false);
  assert.equal(unlocated.published_at, doc.published_at);
  const privateOffer = {
    ...listing,
    deal_type: 'long_rent',
    terms: { rentalPartnerBonusPercent: 37.25 },
  };
  assert.doesNotMatch(
    JSON.stringify(documentOf(privateOffer)),
    /rentalPartnerBonusPercent|37\.25/,
  );
  const pair = documentOf({
    ...listing,
    category: 'room',
    attributes: {
      rooms_in_apartment: 3,
      room_area: 31,
      room_details:
        '[{"area":17,"layout":"isolated"},{"area":14,"layout":"isolated"}]',
    },
  });
  assert.ok(
    pair.attributes.some(
      (a) => a.code === 'room_layout' && a.keyword === 'Все изолированные',
    ),
  );
  assert.doesNotMatch(JSON.stringify(pair), /room_details/);
  assert.doesNotMatch(
    JSON.stringify(doc),
    /secret|seller_id|private_note|room_details|online_viewing/,
  );
  assert.ok(
    doc.attributes.some(
      (attribute) =>
        attribute.code === 'room_layout' &&
        attribute.keyword === 'Есть проходные',
    ),
  );
  const house = documentOf({
    ...listing,
    category: 'house',
    attributes: { area: 90, land_area: 800 },
  });
  assert.equal(house.area, 90);
  assert.deepEqual(house.attributes, [
    { code: 'area', number: 90 },
    { code: 'land_area', number: 800 },
  ]);
  const primary = documentOf({
    ...listing,
    category: 'new_build',
    new_build_sale_contract: 'assignment',
    attributes: { new_build_sale_contract: 'assignment' },
  });
  assert.equal(primary.new_build_sale_contract, 'assignment');
  assert.deepEqual(primary.attributes, []);
  assert.equal(
    documentOf({ ...listing, category: 'new_build' }).new_build_sale_contract,
    undefined,
  );
  assert.deepEqual(doc.location, { lon: 37, lat: 55 });
  assert.equal(doc.street_sort, 'шелепихинская');
  assert.deepEqual(
    doc.attributes.filter(({ code }) =>
      /^(balcony|loggia)(?:_count)?$/.test(code),
    ),
    [
      { code: 'balcony', boolean: true },
      { code: 'loggia', boolean: false },
    ],
  );
  assert.ok(
    doc.attributes.some(
      (attribute) =>
        attribute.code === 'metro_walk_minutes' && attribute.number === 7,
    ),
  );
  assert.ok(
    doc.attributes.some(
      (attribute) =>
        attribute.code === 'refrigerator' && attribute.boolean === false,
    ),
  );
});

test('unconfigured notification adapter defers without acknowledging a send', async () => {
  const { UnconfiguredNotificationTransport } =
    await import('./modules/product/delivery.js');
  assert.equal(
    await new UnconfiguredNotificationTransport().deliver(),
    'deferred',
  );
});

test('a text search uses the match score before publication date and ID', () => {
  const input = searchSchema.parse({ q: 'Тверская 16' });
  assert.equal(input.sort, 'relevance');
  assert.deepEqual(sortSpec(input.sort), [
    { _score: 'desc' },
    { published_at: { order: 'desc', missing: '_last' } },
    { id: 'asc' },
  ]);
});

test('regional search uses an exact region term and leaves legacy searches unrestricted', () => {
  const input = searchSchema.parse({ regionCode: 'moscow' });
  assert.ok(
    JSON.stringify(indexQuery(input)).includes('"region_code":"moscow"'),
  );
  assert.ok(
    !JSON.stringify(indexQuery(searchSchema.parse({}))).includes('region_code'),
  );
  for (const regionCode of ['', 'MOSCOW', '../secret'])
    assert.equal(searchSchema.safeParse({ regionCode }).success, false);
});
test('search cursors reject malformed and expired timestamps before querying the index', async (t) => {
  const now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  let indexCalls = 0;
  const service = new Search(
    { rows: async () => [] } as unknown as ConstructorParameters<
      typeof Search
    >[0],
    {
      alias: 'test',
      request: async () => {
        indexCalls++;
        return {
          hits: {
            hits: Array.from({ length: 21 }, (_, i) => ({
              _id: String(i),
              sort: [now - i, String(i)],
            })),
            total: { value: 21 },
          },
          aggregations: {},
        };
      },
    } as unknown as ConstructorParameters<typeof Search>[1],
    { attach: async () => [] } as unknown as ConstructorParameters<
      typeof Search
    >[2],
    new RegionCatalogue(loadRegionDocuments('config/regions')),
    {} as ConstructorParameters<typeof Search>[4],
  );
  const first = await service.results({});
  assert.ok(first.cursor);
  const original = JSON.parse(
    Buffer.from(first.cursor, 'base64url').toString(),
  );
  assert.equal(original.expires, now + 900_000);
  const cases = [
    ['missing', undefined],
    ['string', 'invalid'],
    ['numeric string', String(now + 1)],
    ['null', null],
    ['NaN serialized as null', NaN],
    ['Infinity serialized as null', Infinity],
    ['negative Infinity serialized as null', -Infinity],
    ['past', now - 1],
    ['expiry boundary', now],
    ['fractional timestamp', now + 0.5],
    ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
  ];
  for (const [name, expires] of cases) {
    const cursor = Buffer.from(
      JSON.stringify({ ...original, expires }),
    ).toString('base64url');
    const callsBefore = indexCalls;
    await assert.rejects(
      service.results({ cursor }),
      /Invalid or expired cursor/,
      String(name),
    );
    assert.equal(indexCalls, callsBefore, String(name));
  }
  const overflow = JSON.stringify(original).replace(
    /"expires":\d+/,
    '"expires":1e309',
  );
  const callsBefore = indexCalls;
  await assert.rejects(
    service.results({ cursor: Buffer.from(overflow).toString('base64url') }),
    /Invalid or expired cursor/,
  );
  assert.equal(indexCalls, callsBefore);
  // A genuine server-generated cursor retains its sort boundary and query binding.
  await service.results({ cursor: first.cursor });
  assert.equal(indexCalls, callsBefore + 1);
  await assert.rejects(
    service.results({ cursor: first.cursor, q: 'changed' }),
    /Invalid or expired cursor/,
  );
  assert.equal(indexCalls, callsBefore + 1);
  for (const after of [null, [], [now], [now, 'id', 'extra']]) {
    const cursor = Buffer.from(JSON.stringify({ ...original, after })).toString(
      'base64url',
    );
    await assert.rejects(
      service.results({ cursor }),
      /Invalid or expired cursor/,
    );
    assert.equal(indexCalls, callsBefore + 1);
  }
});

test('historical countryside routes keep their complete geographic and property scope', async () => {
  const { ruralNode, ruralPage, ruralIndexFilters, ruralSql } =
    await import('./modules/search/rural-catalog.js');
  const village = '/altayskiy-kray/burlinskiy-rayon/selo-burla';
  const node = ruralNode(village)!;
  assert.equal(ruralPage(node).regionCode, 'altai_krai');
  assert.equal(ruralPage(node).breadcrumbs.at(-1)?.name, 'село Бурла');
  assert.ok(
    ruralPage(node).children.some(
      (c) => c.key === village + '/severnaya-ulitsa',
    ),
  );
  assert.ok(node.cities.includes('бурла'));
  const plyos = ruralNode('/ivanovskaya-oblast/privoljskiy-rayon/plyos')!;
  assert.deepEqual(plyos.cities, ['плес']);
  assert.equal(ruralPage(plyos).breadcrumbs.at(-1)?.name, 'Плёс');
  assert.ok(node.areas.includes('бурлинский район'));
  assert.equal(ruralNode('/altayskiy-kray/net-rayona/selo-burla'), undefined);
  assert.equal(ruralNode('/__proto__'), undefined);
  assert.equal(
    ruralNode('/altayskiy-kray/burlinskiy-rayon/taunkhaus')?.categories[0],
    'townhouse',
  );
  const part = ruralNode(
    '/kabardino-balkarskaya-respublika/elbrusskiy-rayon/selo-terskol/chast_doma',
  )!;
  assert.equal(part.offer, 'part');
  assert.ok(
    ruralIndexFilters(part).some(
      (clause) =>
        JSON.stringify(clause).includes('elbrus') ||
        JSON.stringify(clause).includes('эльбрус'),
    ),
  );
  const values: unknown[] = [];
  const clauses = ruralSql(part, (v) => {
    values.push(v);
    return '$' + values.length;
  });
  assert.ok(clauses.join(' ').includes('houseOffer'));
  assert.ok(values.some((v) => Array.isArray(v) && v.includes('терскол')));
  assert.equal(ruralPage(ruralNode('/')!).children.length, 83);
});

test('ready public preview IDs are mapped to small-only URLs; withdrawn rows are omitted', async () => {
  const db = {
    rows: async () => [
      {
        listing_id: 'public',
        photo_ids: ['cover', 'other'],
        paidPlacement: null,
      },
      { listing_id: 'empty', photo_ids: [], paidPlacement: null },
    ],
  };
  const placements = { attach: async (rows: unknown[]) => rows };
  const service = new Search(
    db as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    placements as unknown as ConstructorParameters<typeof Search>[2],
    new RegionCatalogue(loadRegionDocuments('config/regions')),
    {} as ConstructorParameters<typeof Search>[4],
  );
  const rows = await service.cards(
    ['public', 'withdrawn', 'empty'].map(
      (id) => ({ id, attributes: {} }) as PublicRow,
    ),
  );
  assert.deepEqual(
    rows.map((row) => [row.id, row.photoCount, row.media]),
    [
      [
        'public',
        2,
        [
          { id: 'cover', url: '/v1/media/cover/small' },
          { id: 'other', url: '/v1/media/other/small' },
        ],
      ],
      ['empty', 0, []],
    ],
  );
});

test('map reads sorted UUIDs without stored fields and preserves live prices at the limit', async () => {
  const ids = Array.from(
    { length: 2000 },
    (_, i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
  );
  let total = ids.length;
  let sqlCalls = 0;
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        sqlCalls++;
        assert.match(sql, /public_search_listings/);
        assert.match(sql, /ST_Intersects/i);
        assert.deepEqual(values[0], ids);
        // A stale index hit has been removed, and only two entries remain live.
        return [
          { id: ids[1], price: 113, longitude: 37, latitude: 56 },
          { id: ids[2], price: 109, longitude: 37, latitude: 56 },
        ];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {
      alias: 'test',
      request: async (
        path: string,
        method: string,
        payload: Record<string, unknown>,
      ) => {
        assert.equal(path, '/test/_search');
        assert.equal(method, 'POST');
        assert.equal(payload.size, 2000);
        assert.equal(payload.stored_fields, '_none_');
        assert.equal(payload._source, false);
        assert.equal(payload.track_total_hits, true);
        assert.deepEqual(payload.sort, [{ id: 'asc' }]);
        assert.match(JSON.stringify(payload.query), /geo_bounding_box/);
        return {
          timed_out: false,
          _shards: { total: 1, successful: 1, failed: 0 },
          hits: {
            total: { value: total, relation: 'eq' },
            hits: ids.map((id) => ({ sort: [id] })),
          },
        };
      },
    } as unknown as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    new RegionCatalogue(loadRegionDocuments('config/regions')),
    {} as ConstructorParameters<typeof Search>[4],
  );
  for (total of [2000, 2001]) {
    const result = await search.map({ bounds: [10, 35, 150, 70] });
    assert.equal(result.truncated, total > 2000);
    assert.equal(result.matched, 2);
    assert.deepEqual(result.extent, total > 2000 ? null : [37, 56, 37, 56]);
    assert.deepEqual(
      result.markers.map((m) => [m.id, m.listingIds, m.count, m.minPrice]),
      [[ids[1], ids.slice(1, 3), 2, 109]],
    );
  }
  assert.equal(sqlCalls, 2);
});

test('map rejects incomplete, invalid or ambiguous keys before the visibility query', async () => {
  const key = (n: number) => ({
    sort: ['00000000-0000-4000-8000-00000000000' + n],
  });
  const valid = {
    timed_out: false,
    _shards: { total: 1, successful: 1, failed: 0 },
  };
  const total = { value: 2, relation: 'eq' };
  const hits = { total, hits: [key(1), key(2)] };
  let response: unknown;
  const search = new Search(
    {
      rows: async () => assert.fail('Unexpected SQL query'),
    } as unknown as ConstructorParameters<typeof Search>[0],
    {
      alias: 'test',
      request: async () => response,
    } as unknown as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    new RegionCatalogue(loadRegionDocuments('config/regions')),
    {} as ConstructorParameters<typeof Search>[4],
  );
  for (response of [
    { ...valid, hits, timed_out: true },
    { ...valid, hits, terminated_early: true },
    { ...valid, hits, _shards: { total: 2, successful: 1, failed: 1 } },
    { ...valid, hits, _shards: { total: 2, successful: 1, failed: 0 } },
    { ...valid, hits: { ...hits, total: { value: 2, relation: 'gte' } } },
    { ...valid, hits: { total, hits: [key(1)] } },
    { ...valid, hits: { total, hits: [key(1), {}] } },
    { ...valid, hits: { total, hits: [key(1), { sort: ['invalid'] }] } },
    { ...valid, hits: { total, hits: [key(1), key(1)] } },
    { ...valid, hits: { total, hits: [key(2), key(1)] } },
  ])
    await assert.rejects(search.map({ bounds: [10, 35, 150, 70] }), {
      status: 503,
    });
});

test('search indexing requires document ID and sort key to agree, including tombstones', async () => {
  const writes: unknown[] = [];
  const writer = {
    alias: 'test',
    request: async (_path: string, _method: string, body: unknown) => {
      writes.push(body);
    },
  };
  for (const doc of [{ id: 'different' }, {}])
    await assert.rejects(
      SearchIndex.prototype.write.call(writer, 'a', '1', doc),
      /ID mismatch/,
    );
  assert.equal(writes.length, 0);
  await SearchIndex.prototype.write.call(writer, 'a', '2', { id: 'a' });
  await SearchIndex.prototype.write.call(writer, 'b', '3', null);
  assert.deepEqual(
    writes.map((doc) => (doc as { id: string }).id),
    ['a', 'b'],
  );
});
