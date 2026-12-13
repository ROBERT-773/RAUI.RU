import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OperationsController,
  searchStatus,
  searchDiskSpace,
} from './modules/operations/operations';
import { Telemetry, requestTrace } from './modules/operations/telemetry';
test('Telemetry labels only registered route templates and bounded method/status classes', () => {
  const metrics = new Telemetry();
  metrics.routes(['/v1/listings/:id']);
  for (let n = 0; n < 1000; n++)
    metrics.record('/private/' + n, 'secret' + n, 599, 0.4);
  metrics.record('/v1/listings/:id', 'GET', 200, 0.1);
  const output = metrics.prometheus();
  assert.ok(output.includes('route="unmatched",method="OTHER",status="5xx"'));
  assert.ok(output.includes('route="/v1/listings/:id"'));
  assert.ok(!output.includes('/private/') && !output.includes('secret'));
  assert.ok(output.length < 10000);
  assert.ok(output.includes('le="0.3"} 1'));
});
test('Trace IDs are generated or strictly W3C validated and caller identifiers never become log metadata', () => {
  for (const value of [
    'private-secret',
    '00-' + '0'.repeat(32) + '-' + '0'.repeat(16) + '-01',
    '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16) + '-01\nsecret',
  ]) {
    const trace = requestTrace(value);
    assert.match(trace.traceId, /^[a-f0-9]{32}$/);
    assert.match(trace.spanId, /^[a-f0-9]{16}$/);
    assert.notEqual(trace.traceId, '0'.repeat(32));
    assert.equal(trace.parentSpanId, undefined);
  }
  const trace = requestTrace(
    '00-' + 'a'.repeat(32) + '-' + 'b'.repeat(16) + '-01',
  );
  assert.equal(trace.traceId, 'a'.repeat(32));
  assert.equal(trace.parentSpanId, 'b'.repeat(16));
});

const alias = 'raui-listings',
  target = 'raui-listings-v3-1';
const flags = [
  'index.blocks.read_only',
  'index.blocks.read_only_allow_delete',
  'index.blocks.write',
  'index.blocks.search_only',
];
test('disk probe reports the lowest free space without exposing nodes or mounts', async () => {
  const server =
    (nodes: unknown, failed = 0) =>
    async () =>
      Response.json({ _nodes: { failed }, nodes });
  const disk = (available: number, total: number) => ({
    available_in_bytes: available,
    total_in_bytes: total,
  });
  const node = (...data: unknown[]) => ({ fs: { data } });
  const got = await searchDiskSpace(
    config,
    server({
      first: node(disk(51, 100), disk(12, 200)),
      second: node(disk(10, 100)),
    }),
  );
  assert.deepEqual(got, {
    minimumAvailableBytes: 10,
    minimumAvailableFraction: 0.06,
  });
  assert.deepEqual(
    await searchDiskSpace(config, server({ only: node(disk(0, 100)) })),
    { minimumAvailableBytes: 0, minimumAvailableFraction: 0 },
  );
  for (const nodes of [
    {},
    { only: node() },
    { only: node(disk(-1, 100)) },
    { only: node(disk(101, 100)) },
  ]) {
    assert.equal(await searchDiskSpace(config, server(nodes)), null);
  }
  assert.equal(
    await searchDiskSpace(config, server({ ok: node(disk(30, 100)) }, 1)),
    null,
  );
  assert.equal(
    await searchDiskSpace(
      config,
      async () => new Response(null, { status: 403 }),
    ),
    null,
  );
});

const defaults = Object.fromEntries(flags.map((k) => [k, 'false']));
const config = {
  OPENSEARCH_URL: 'http://127.0.0.1:9200',
  OPENSEARCH_ALIAS: alias,
};
const json = (x: unknown) => new Response(JSON.stringify(x));
const health = (status = 'yellow', indices = [target]) => ({
  status,
  timed_out: false,
  indices: Object.fromEntries(indices.map((i) => [i, { status }])),
});
const settings = (blocks: Record<string, string | boolean> = {}) => ({
  settings: blocks,
  defaults,
});

test('search health and blocks use the configured catalogue; default and explicit flags affect its metric only', async () => {
  for (const flag of flags) {
    const paths: string[] = [];
    const http = async (url: string, init: RequestInit) => {
      const parsed = new URL(url);
      paths.push(parsed.pathname);
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal);
      if (parsed.pathname.startsWith('/_cluster/health')) return json(health());
      assert.equal(parsed.searchParams.get('include_defaults'), 'true');
      assert.equal(parsed.searchParams.get('flat_settings'), 'true');
      return json({ [target]: settings({ [flag]: 'true' }) });
    };
    assert.equal(await searchStatus(config, http), 'index_blocked');
    assert.deepEqual(paths, [
      '/_cluster/health/' + alias,
      '/' + alias + '/_settings/index.blocks.*',
    ]);
  }
  const diagnose = (data: unknown) =>
    searchStatus(config, async (url) =>
      json(url.includes('/_cluster/health') ? health() : data),
    );
  assert.equal(
    await diagnose({
      [target]: settings(),
      unrelated: settings({ 'index.blocks.write': true }),
    }),
    'ok',
  );
  assert.equal(
    await diagnose({
      [target]: {
        settings: { 'index.blocks.write': false },
        defaults: { ...defaults, 'index.blocks.write': 'true' },
      },
    }),
    'ok',
  );
  assert.equal(
    await diagnose({
      [target]: {
        settings: {},
        defaults: {
          ...defaults,
          'index.blocks.read_only_allow_delete': 'true',
        },
      },
    }),
    'index_blocked',
  );
  assert.equal(
    await diagnose({
      [target]: { settings: { 'index.blocks.write': 'garbage' }, defaults },
    }),
    'unavailable',
  );
  for (const status of ['ok', 'index_blocked', 'unavailable']) {
    const operations = {
      snapshot: async () => ({
        dependencies: 'ok',
        search: status,
        queues: [],
        failures: {
          ai_fallbacks: 0,
          ai_failures: 0,
          ai_uncertain: 0,
          payments: 0,
        },
      }),
    };
    const metrics = await new OperationsController(
      operations as never,
      new Telemetry(),
    ).metrics();
    assert.ok(
      metrics.includes(
        'raui_dependency_up{dependency="opensearch"} ' +
          (status === 'ok' ? 1 : 0),
      ),
    );
    assert.ok(!metrics.includes(target));
  }
});

test('catalogue reports missing, malformed, timeout, red and oversized upstream data without reflecting it', async () => {
  for (const bad of [
    new Response('details', { status: 404 }),
    new Response('x'.repeat(16385)),
    json(health('red')),
    json({ ...health(), timed_out: true }),
    json({ status: 'green', timed_out: false, indices: {} }),
    json({ status: 'private-secret' }),
    json({
      status: 'green',
      timed_out: false,
      indices: { [target]: { status: 'unexpected' } },
    }),
    new Response(null),
  ]) {
    assert.equal(await searchStatus(config, async () => bad), 'unavailable');
  }
  for (const bad of [
    new Response('details', { status: 404 }),
    json({}),
    json({ unrelated: settings() }),
    json({ [target]: [] }),
    json({ [target]: { settings: {}, defaults: {} } }),
    new Response('x'.repeat(16385)),
  ]) {
    assert.equal(
      await searchStatus(config, async (url) =>
        url.includes('/_cluster/health') ? json(health('green')) : bad,
      ),
      'unavailable',
    );
  }
  assert.equal(
    await searchStatus(config, async () => {
      throw Error('private-secret');
    }),
    'unavailable',
  );
});

test('a multi-index alias checks its designated write target while another generation can stay read-only', async () => {
  const old = 'previous',
    live = 'current';
  const status = (write: string | null) =>
    searchStatus(config, async (url) => {
      if (url.includes('/_cluster/health'))
        return json(health('green', [old, live]));
      if (url.includes('/_alias/'))
        return json(
          Object.fromEntries(
            [old, live].map((i) => [
              i,
              { aliases: { [alias]: { is_write_index: i === write } } },
            ]),
          ),
        );
      return json({
        [old]: settings({ 'index.blocks.read_only': 'true' }),
        [live]: settings(),
      });
    });
  assert.equal(await status(live), 'ok');
  assert.equal(await status(old), 'index_blocked');
  assert.equal(await status(null), 'unavailable');
});
