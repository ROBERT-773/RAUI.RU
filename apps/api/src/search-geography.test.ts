import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OpenAPIObject } from '@nestjs/swagger';
import { z } from 'zod';
import { enrichOpenApi } from './common/openapi';
import type { Actor } from './common/security';
import { RegionCatalogue, loadRegionDocuments } from './modules/geo/regions';
import { Product } from './modules/product/product';
import {
  indexQuery,
  searchSchema,
  searchWithoutCursorSchema,
} from './modules/search/contracts';
import { Search } from './modules/search/search';

const firstDistrict = { locality: 'Москва', district: 'Центральный' };
const secondDistrict = {
  locality: 'Зеленоград',
  district: 'Посёлок Восточный',
};
const fullRegion = { regionCode: 'moscow_oblast' };
const selection = {
  geoAreas: [
    { regionCode: 'moscow', districts: [firstDistrict, secondDistrict] },
    fullRegion,
  ],
};

function searchWith(rows: ConstructorParameters<typeof Search>[0]['rows']) {
  return new Search(
    { rows } as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    new RegionCatalogue(loadRegionDocuments('config/regions')),
    {} as ConstructorParameters<typeof Search>[4],
  );
}

test('geography normalizes duplicate pairs and groups without widening an exact pair', () => {
  const unordered = {
    geoAreas: [
      { ...fullRegion, districts: [{ locality: 'Мытищи', district: 'Центр' }] },
      { regionCode: 'moscow', districts: [firstDistrict, firstDistrict] },
      fullRegion,
      {
        regionCode: 'moscow',
        districts: [{ ...secondDistrict, locality: ' Зеленоград ' }],
      },
    ],
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    assert.deepEqual(schema.parse(unordered).geoAreas, [
      { regionCode: 'moscow', districts: [secondDistrict, firstDistrict] },
      fullRegion,
    ]);
    assert.deepEqual(schema.parse(unordered), schema.parse(selection));
  }
});

test('geography rejects ambiguous formats, malformed values and oversized selections', () => {
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    for (const legacy of [
      { regionCode: 'moscow' },
      { locality: '' },
      { district: 'Центральный' },
      { districts: ['Центральный'] },
    ]) {
      assert.equal(
        schema.safeParse({ ...selection, ...legacy }).success,
        false,
      );
      assert.equal(schema.safeParse(legacy).success, true);
    }
    for (const geoAreas of [
      [],
      Array(9).fill(fullRegion),
      [{ regionCode: 'MOSCOW' }],
      [{ regionCode: 'moscow', districts: [] }],
      [
        {
          regionCode: 'moscow',
          districts: [{ ...firstDistrict, locality: '  ' }],
        },
      ],
      [
        {
          regionCode: 'moscow',
          districts: [{ ...firstDistrict, district: 'a\u0000b' }],
        },
      ],
      [
        {
          regionCode: 'moscow',
          districts: [{ ...firstDistrict, id: 'legacy' }],
        },
      ],
      [
        { regionCode: 'moscow', districts: Array(17).fill(firstDistrict) },
        { ...fullRegion, districts: Array(16).fill(firstDistrict) },
      ],
    ]) {
      assert.equal(schema.safeParse({ geoAreas }).success, false);
    }
  }
});

test('search index groups district pairs while map and project constraints intersect', () => {
  const bounds = [36, 55, 39, 57];
  const polygon = [
    [37, 55],
    [38, 55],
    [38, 56],
    [37, 55],
  ];
  const complexId = 'c0dcd1bc-f8d8-458e-bd03-61d0bff14087';
  const input = searchSchema.parse({
    ...selection,
    metroStations: ['Таганская'],
    complexId,
    bounds,
    polygon,
  });
  const { bool } = indexQuery(input);
  assert.deepEqual(
    bool.filter.find((filter) =>
      JSON.stringify(filter).includes('"region_code":"moscow_oblast"'),
    ),
    {
      bool: {
        minimum_should_match: 1,
        should: [
          {
            bool: {
              filter: [{ term: { region_code: 'moscow' } }],
              minimum_should_match: 1,
              should: [
                {
                  bool: {
                    filter: [
                      { term: { locality: 'Зеленоград' } },
                      { term: { district: 'Посёлок Восточный' } },
                    ],
                  },
                },
                {
                  bool: {
                    filter: [
                      { term: { locality: 'Москва' } },
                      { term: { district: 'Центральный' } },
                    ],
                  },
                },
              ],
            },
          },
          { term: { region_code: 'moscow_oblast' } },
        ],
      },
    },
  );
  for (const filter of [
    'complex_id',
    'attributes.keyword',
    'geo_bounding_box',
    'geo_polygon',
  ])
    assert.ok(
      bool.filter.some((entry) =>
        JSON.stringify(entry).includes('"' + filter + '"'),
      ),
    );
});

test('live results and markers use the same region and locality-district predicates', async () => {
  const calls: { sql: string; args: unknown[] }[] = [];
  const search = searchWith(async (sql, args) => {
    calls.push({ sql, args: args ?? [] });
    return [];
  });
  const input = searchSchema.parse({
    ...selection,
    metroStations: ['Таганская'],
    complexId: 'c0dcd1bc-f8d8-458e-bd03-61d0bff14087',
    bounds: [36, 55, 39, 57],
  });
  const ids = ['8e58279d-20cb-4558-9419-4018d2581920'];
  await search.eligible(ids, input);
  await search.eligible(ids, input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, args } of calls) {
    assert.match(
      sql,
      /AND \(\(v.region_code=\$3 AND \(\(v.locality=\$4 AND v.district=\$5\) OR \(v.locality=\$6 AND v.district=\$7\)\)\) OR v.region_code=\$8\)/,
    );
    assert.match(sql, /listing_project_search_links/);
    assert.match(sql, /ST_Intersects/);
    assert.deepEqual(args.slice(2, 8), [
      'moscow',
      'Зеленоград',
      'Посёлок Восточный',
      'Москва',
      'Центральный',
      'moscow_oblast',
    ]);
  }
});

test('scoped locality uses the same exact settlement names in the index and in live SQL', async () => {
  const calls: { sql: string; args: unknown[] }[] = [];
  const search = searchWith(async (sql, args) => {
    calls.push({ sql, args: args ?? [] });
    return [];
  });
  const id = '8e58279d-20cb-4558-9419-4018d2581920';
  const scope = { regionCode: 'khanty_mansi' };
  for (const locality of ['Белый Яр', 'белый яр']) {
    const input = searchSchema.parse({ ...scope, locality });
    const filters = indexQuery(input).bool.filter;
    assert.deepEqual(filters[1], { term: { region_code: scope.regionCode } });
    const {
      terms: { locality: names },
    } = filters[2] as { terms: { locality: string[] } };
    assert.ok(names.includes('Белый Яр') && names.includes('пгт Белый Яр'));
    assert.ok(!names.includes('пгт Белый Яр Верхний'));
    assert.equal(new Set(names).size, names.length);
    await search.eligible([id], input, 'marker');
    const call = calls.at(-1)!;
    assert.match(call.sql, /locality=ANY\(\$\d+::text\[\]\)/);
    assert.ok(call.args.includes(scope.regionCode));
    assert.deepEqual(call.args[2], names);
  }
  for (const definition of [
    { locality: 'Белый Яр' },
    { ...scope, locality: 'пгт Белый Яр' },
    { ...scope, locality: 'Белый Яр', district: 'Центральный' },
  ]) {
    const input = searchSchema.parse(definition);
    const filters = indexQuery(input).bool.filter;
    assert.ok(
      filters.some(
        (row) =>
          JSON.stringify(row) ===
          JSON.stringify({ term: { locality: definition.locality } }),
      ),
    );
    await search.eligible([id], input);
    assert.ok(calls.at(-1)!.args.includes(definition.locality));
  }
});

test('district lookup preserves precise names and validates its region', async () => {
  const rows = [
    { regionCode: 'moscow', ...firstDistrict },
    { regionCode: 'moscow', locality: 'Зеленоград ', district: 'Центр' },
  ];
  const queries: { sql: string; args: unknown[] }[] = [];
  const lookup = (async (sql: string, args: unknown[]) => {
    queries.push({ sql, args });
    return sql.includes(' AS name ') ? [{ name: 'Таганская' }] : rows;
  }) as ConstructorParameters<typeof Search>[0]['rows'];
  const search = searchWith(lookup);
  assert.deepEqual(
    await search.locations({
      kind: 'district',
      regionCode: 'moscow',
      q: ' Цен ',
    }),
    { items: [rows[0]] },
  );
  assert.match(queries[0]!.sql, /FROM public_search_listings/);
  assert.deepEqual(queries[0]!.args, ['moscow', null, 'Цен']);
  await assert.rejects(search.locations({ kind: 'district' }), { status: 400 });
  await assert.rejects(
    search.locations({ kind: 'district', regionCode: 'unknown_zone' }),
    { status: 400 },
  );
  assert.deepEqual(await search.locations({ kind: 'metro' }), {
    items: ['Таганская'],
  });
});

test('results, map, selected results and saved searches reject an unconfigured region', async () => {
  const search = searchWith(async () =>
    assert.fail('Unexpected database call'),
  );
  const definition = { geoAreas: [fullRegion, { regionCode: 'unknown_zone' }] };
  const product = new Product(
    search.db,
    {} as ConstructorParameters<typeof Product>[1],
    search,
    {} as ConstructorParameters<typeof Product>[3],
  );
  const actor = {} as Actor;
  for (const request of [
    () => search.results(definition),
    () => search.map({ ...definition, bounds: [36, 55, 39, 57] }),
    () =>
      search.selection({
        definition,
        ids: ['8e58279d-20cb-4558-9419-4018d2581920'],
      }),
    () => product.save(actor, { name: 'Районы', definition }),
  ]) {
    await assert.rejects(request, { status: 400 });
  }
});

test('OpenAPI describes both lookup responses and the independent composite geography', () => {
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    const json = z.toJSONSchema(schema, { io: 'input' });
    assert.match(JSON.stringify(json.properties?.geoAreas), /"maxItems":8/);
    assert.match(JSON.stringify(json.properties?.geoAreas), /"maxItems":32/);
    assert.match(
      JSON.stringify(json.allOf),
      /"required":\["geoAreas"\].*"required":\["regionCode"\].*"required":\["districts"\]/,
    );
  }
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'Search', version: 'test' },
    paths: { '/v1/search/locations': { get: { responses: {} } } },
  };
  enrichOpenApi(document);
  const location = document.paths['/v1/search/locations']!.get!;
  assert.match(
    JSON.stringify(location.parameters),
    /"city","metro","district"/,
  );
  assert.match(
    JSON.stringify(location.responses[200]),
    /"locality".*"district".*"regionCode"/,
  );
});
