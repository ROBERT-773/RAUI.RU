import { BadRequestException } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { enrichOpenApi } from '../../common/openapi';
import type { Database } from '../database/database';
import { TravelAreas, TravelTimeController } from './travel-time';

const from = { lat: 55.9389, lon: 37.4927 };
const targets = Array.from({ length: 5 }, (_, i) => ({
  lat: from.lat + i / 1000,
  lon: from.lon + (i + 1) / 1000,
}));
const emptyRoute = { walkMinutes: null, transitMinutes: null };
const coverage = {
  type: 'Polygon',
  coordinates: [
    [
      [37, 55],
      [38, 55],
      [38, 56],
      [37, 56],
      [37, 55],
    ],
  ],
};

function configure(
  t: TestContext,
  settings: { walking?: boolean; transit?: 'key-only' | 'licensed' } = {},
) {
  const env = {
    VALHALLA_URL: settings.walking ? 'http://router.test/' : undefined,
    VALHALLA_COVERAGE_FILE: undefined,
    VALHALLA_COVERAGE_GEOJSON: JSON.stringify(coverage),
    VALHALLA_COVERAGE_LABEL: 'Тестовое покрытие',
    VALHALLA_SOURCE_URL: 'https://example.test/coverage',
    VALHALLA_ATTRIBUTION: 'Тестовый источник',
    VALHALLA_ATTRIBUTION_URL: 'https://example.test/license',
    YANDEX_TRANSIT_MATRIX_API_KEY: settings.transit
      ? 'test-matrix-key'
      : undefined,
    YANDEX_TRANSIT_MATRIX_STORAGE_LICENSED:
      settings.transit === 'licensed' ? 'true' : undefined,
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function controller(eligibleTargets: { index: number; walk: boolean }[] = []) {
  return new TravelTimeController(
    new TravelAreas({
      rows: async (query: string) => {
        if (query.includes('ST_IsValid')) return [{ valid: true }];
        if (query.includes('jsonb_array_elements')) {
          assert.match(query, /ST_DWithin\(.*8000\)/);
          return eligibleTargets;
        }
        assert.match(query, /ST_Covers/);
        return [{ ok: true }];
      },
    } as unknown as Database),
  );
}

test('station routing validates the coordinate range and target count at the HTTP boundary', () => {
  const api = controller();
  for (const body of [
    { from, targets: [] },
    { from, targets: Array(13).fill(from) },
    { from, targets: [{ lat: 91, lon: 37 }] },
    { from, targets: [{ lat: 55, lon: '37' }] },
    { from, targets: [from], mode: 'auto' },
  ]) {
    assert.throws(() => api.stations(body), BadRequestException);
  }
});

test('OpenAPI describes the protected station batch and nullable result fields', () => {
  const path = '/v1/geo/travel-time/stations';
  const document: OpenAPIObject = {
    openapi: '3.1.0',
    info: { title: 'Test', version: '1' },
    paths: { [path]: { post: { responses: {} } } },
  };
  enrichOpenApi(document);
  const operation = document.paths[path]!.post!;
  assert.deepEqual(operation.security, [{ bearer: [] }, { cookie: [] }]);
  const request = JSON.stringify(operation.requestBody);
  assert.match(request, /"required":\["from","targets"\]/);
  assert.match(request, /"maxItems":12/);
  const response = JSON.stringify(operation.responses['201']);
  assert.match(response, /"walkMinutes":\{"anyOf":/);
  assert.match(response, /"transitMinutes":\{"anyOf":/);
  assert.match(response, /"type":"null"/);
});

test('station routing uses bounded pedestrian requests and reports failures in place', async (t) => {
  configure(t, { walking: true });
  let running = 0;
  let maximum = 0;
  const requested: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    assert.equal(input.href, 'http://router.test/route');
    const data = JSON.parse(String(init.body));
    assert.equal(data.costing, 'pedestrian');
    assert.deepEqual(data.locations[0], from);
    requested.push(data.locations[1]);
    maximum = Math.max(maximum, ++running);
    await setImmediate();
    running--;
    const i = targets.findIndex(
      (target) => target.lon === data.locations[1].lon,
    );
    if (i === 1) return new Response('', { status: 503 });
    if (i === 3)
      return Response.json({ trip: { summary: { time: 'invalid' } } });
    return Response.json({ trip: { summary: { time: 61 + i } } });
  });
  const api = controller([0, 1, 3, 4].map((index) => ({ index, walk: true })));
  assert.deepEqual(await api.stations({ from, targets }), {
    routes: [
      { walkMinutes: 2, transitMinutes: null },
      emptyRoute,
      emptyRoute,
      emptyRoute,
      { walkMinutes: 2, transitMinutes: null },
    ],
  });
  assert.deepEqual(requested, [targets[0], targets[1], targets[3], targets[4]]);
  assert.ok(maximum <= 3 && maximum > 1);
});

test('licensed transit uses one matrix and preserves destination positions and failures', async (t) => {
  configure(t, { transit: 'licensed' });
  const fetchMatrix = t.mock.method(globalThis, 'fetch', async (input: URL) => {
    assert.equal(
      input.origin + input.pathname,
      'https://api.routing.yandex.net/v2/distancematrix',
    );
    assert.equal(input.searchParams.get('mode'), 'transit');
    assert.equal(input.searchParams.get('apikey'), 'test-matrix-key');
    assert.equal(input.searchParams.get('origins'), `${from.lat},${from.lon}`);
    assert.equal(
      input.searchParams.get('destinations'),
      [targets[0]!, targets[2]!, targets[3]!]
        .map(({ lat, lon }) => `${lat},${lon}`)
        .join('|'),
    );
    return Response.json({
      rows: [
        {
          elements: [
            { status: 'OK', duration: { value: 1741 } },
            { status: 'FAIL' },
            { status: 'OK', duration: { value: 1801 } },
          ],
        },
      ],
    });
  });
  const api = controller([0, 2, 3].map((index) => ({ index, walk: false })));
  assert.deepEqual(await api.stations({ from, targets }), {
    routes: [
      { walkMinutes: null, transitMinutes: 30 },
      emptyRoute,
      emptyRoute,
      { walkMinutes: null, transitMinutes: 31 },
      emptyRoute,
    ],
  });
  assert.equal(fetchMatrix.mock.callCount(), 1);
});

test('a mismatched matrix shape does not shift values or replace pedestrian results', async (t) => {
  configure(t, { walking: true, transit: 'licensed' });
  t.mock.method(globalThis, 'fetch', async (input: URL) =>
    input.host === 'router.test'
      ? Response.json({ trip: { summary: { time: 61 } } })
      : Response.json({
          rows: [{ elements: [{ status: 'OK', duration: { value: 380 } }] }],
        }),
  );
  const api = controller([0, 1].map((index) => ({ index, walk: true })));
  assert.deepEqual(await api.stations({ from, targets: targets.slice(0, 2) }), {
    routes: [
      { walkMinutes: 2, transitMinutes: null },
      { walkMinutes: 2, transitMinutes: null },
    ],
  });
});

test('a transit key alone keeps calls to the paid matrix disabled', async (t) => {
  configure(t, { transit: 'key-only' });
  t.mock.method(globalThis, 'fetch', async () =>
    assert.fail('Unexpected provider call'),
  );
  const api = controller([{ index: 0, walk: false }]);
  assert.deepEqual(await api.stations({ from, targets: [targets[0]] }), {
    routes: [emptyRoute],
  });
});

test('station routing does not increase concurrency when batches overlap', async (t) => {
  configure(t, { walking: true });
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchRoute = t.mock.method(globalThis, 'fetch', async () => {
    await pending;
    return Response.json({ trip: { summary: { time: 61 } } });
  });
  const api = controller([{ index: 0, walk: true }]);
  const body = { from, targets: [targets[0]] };
  const batches = Array.from({ length: 4 }, () => api.stations(body));
  try {
    assert.deepEqual(await api.stations(body), { routes: [emptyRoute] });
  } finally {
    release();
  }
  assert.deepEqual(
    await Promise.all(batches),
    Array(4).fill({
      routes: [{ walkMinutes: 2, transitMinutes: null }],
    }),
  );
  assert.equal(fetchRoute.mock.callCount(), 4);
});

test('the existing single-station route retains its original minutes response', async (t) => {
  configure(t, { walking: true });
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ trip: { summary: { time: 61 } } }),
  );
  assert.deepEqual(await controller().walk({ from, to: targets[0] }), {
    minutes: 2,
  });
});
