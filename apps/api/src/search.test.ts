import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchSchema, indexQuery, sortSpec } from './modules/search/contracts';
import { listingMapping, SearchIndex } from './modules/search/index';
import { documentOf, PublicRow, Search } from './modules/search/search';
import { RegionCatalogue, loadRegionDocuments } from './modules/geo/regions';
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
test('metro uses one exact OR on the public station attribute and preserves the independent walking limit', () => {
  const input = searchSchema.parse({
    metroStations: ['Тверская', 'Сокол', 'Сокол'],
    attributes: { metro: 'Перово', metro_walk_minutes: { max: 10 } },
  });
  assert.deepEqual(input.metroStations, ['Сокол', 'Тверская']);
  const filters = indexQuery(input).bool.filter;
  assert.ok(
    filters.some(
      (filter) =>
        JSON.stringify(filter) ===
        JSON.stringify({
          nested: {
            path: 'attributes',
            query: {
              bool: {
                filter: [
                  { term: { 'attributes.code': 'metro' } },
                  { terms: { 'attributes.keyword': ['Сокол', 'Тверская'] } },
                ],
              },
            },
          },
        }),
    ),
  );
  assert.match(JSON.stringify(filters), /metro_walk_minutes/);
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
      updated = true;
    },
  });
  assert.ok(updated);
});

test('live metro selection passes one text array to PostgreSQL and an independent maximum', async () => {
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
  assert.match(calls[0]!.sql, /\(attributes->>'metro'\)=ANY\(\$2::text\[\]\)/);
  assert.deepEqual(calls[0]!.values, [
    ['fixture-id'],
    ['Сокол', 'Тверская'],
    'metro_walk_minutes',
    12,
  ]);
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
    ['Есть проходные', ['mixed']],
    ['Все изолированные', ['isolated', 'single']],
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
    ['public', 'withdrawn', 'empty'].map((id) => ({ id }) as PublicRow),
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
