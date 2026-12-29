import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import StatusReporter, {
  projects,
  lanes,
  verifyProjects,
  permittedSkips,
} from './e2e-projects.mjs';
import {
  fixturePhone,
  trackProcess,
  waitService,
  terminate,
  boundedOperation,
  watchPoolErrors,
} from './e2e-runtime.mjs';
test('fixture phones remain distinct and valid across the third digit', () => {
  const values = Array.from({ length: 256 }, (_, i) => fixturePhone(i + 1));
  assert.equal(new Set(values).size, values.length);
  for (const phone of values) assert.match(phone, /^\+79\d{9}$/);
  for (const invalid of [0, -1, 1.5, 1e9])
    assert.throws(() => fixturePhone(invalid), RangeError);
});

const timeout = (milliseconds) =>
  new Promise((resolve) =>
    setTimeout(() => resolve('unbounded'), milliseconds),
  );
const outcome = (promise) =>
  promise.then(
    () => 'success',
    () => 'rejected',
  );
test('Initialization errors cannot print credential-bearing database URLs', () => {
  const marker = 'SYNTHETIC_PRIVATE_STARTUP_MARKER';
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./product-e2e.mjs', import.meta.url))],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        DATABASE_URL: `postgresql://fixture:${marker}@[::1`,
        NODE_ENV: 'test',
      },
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  assert.equal(result.status, 1);
  assert.ok(!(result.stdout + result.stderr).includes(marker));
  assert.match(result.stderr, /E2E initialization failed/);
});
test('Readiness deadline rejects even when fetch never settles', async () => {
  const signals = [];
  const result = await Promise.race([
    outcome(
      waitService('http://127.0.0.1/health', [], {
        deadlineMs: 40,
        requestMs: 10,
        pollMs: 1,
        fetch: (_url, { signal }) => {
          signals.push(signal);
          return new Promise(() => {});
        },
      }),
    ),
    timeout(200),
  ]);
  assert.equal(result, 'rejected');
  assert.ok(signals.length > 0 && signals.every((signal) => signal.aborted));
});
test('Readiness cancels response bodies and cleanup cannot hang on diagnostics streams', async () => {
  let cancelled = false;
  await waitService('http://127.0.0.1/health', [], {
    fetch: async () =>
      new Response(
        new ReadableStream({
          cancel: () => {
            cancelled = true;
          },
        }),
      ),
  });
  assert.equal(cancelled, true);
  const child = new EventEmitter();
  const record = trackProcess(child, 'api');
  child.emit('exit', 0, null);
  record.logCompletion = new Promise(() => {});
  await assert.rejects(
    terminate(record, { logMs: 10 }),
    /log cleanup deadline/,
  );
});
test('Spawn failure is handled immediately and aborts readiness', async () => {
  const child = new EventEmitter();
  const record = trackProcess(child, 'api');
  assert.doesNotThrow(() =>
    child.emit('error', new Error('private fixture error')),
  );
  assert.equal(record.outcome.spawnError, true);
  await assert.rejects(
    waitService('http://127.0.0.1/health', [record], {
      fetch: async () => new Response('ok'),
    }),
    /Service exited/,
  );
});
test('Readiness rejects a service that already exited normally', async () => {
  const child = new EventEmitter();
  const record = trackProcess(child, 'api');
  child.emit('exit', 0, null);
  await assert.rejects(
    waitService('http://127.0.0.1/health', [record], {
      fetch: async () => new Response('ok'),
    }),
    /Service exited/,
  );
});
test('Cleanup recognizes an earlier signal exit and escalates an ignored SIGTERM', async () => {
  const ended = new EventEmitter();
  ended.exitCode = null;
  ended.signalCode = 'SIGTERM';
  ended.kill = () => {
    throw new Error('Already exited process must not be killed');
  };
  const first = trackProcess(ended, 'api');
  ended.emit('exit', null, 'SIGTERM');
  assert.equal(
    await Promise.race([
      outcome(terminate(first, { termMs: 10, killMs: 10 })),
      timeout(100),
    ]),
    'success',
  );
  const child = new EventEmitter();
  child.exitCode = null;
  const signals = [];
  child.kill = (signal) => {
    signals.push(signal);
    if (signal === 'SIGKILL')
      queueMicrotask(() => child.emit('exit', null, 'SIGKILL'));
    return true;
  };
  const record = trackProcess(child, 'web');
  assert.equal(
    await Promise.race([
      outcome(terminate(record, { termMs: 10, killMs: 10 })),
      timeout(100),
    ]),
    'success',
  );
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
});

test('Late log errors and permanently stuck cleanup operations cannot pass', async () => {
  const child = new EventEmitter();
  const record = trackProcess(child, 'api');
  child.emit('exit', 0, null);
  record.logCompletion = new Promise((resolve) =>
    queueMicrotask(() => {
      record.logFailed = true;
      resolve();
    }),
  );
  await assert.rejects(terminate(record), /log cleanup failed/);
  await assert.rejects(
    boundedOperation(() => new Promise(() => {}), 10),
    /cleanup deadline/,
  );
  assert.equal(
    await boundedOperation(() => Promise.resolve('complete'), 10),
    'complete',
  );
});

test('Idle database errors are sanitized, abort pending work and retain cleanup access', async () => {
  const pool = new EventEmitter();
  const marker = 'PRIVATE_DATABASE_IDLE_ERROR';
  let failures = 0;
  const monitor = watchPoolErrors([pool], () => failures++);
  const waiting = monitor.run(() => new Promise(() => {}));
  assert.doesNotThrow(() => pool.emit('error', new Error(marker)));
  await assert.rejects(waiting, (error) => {
    assert.equal(error.message, 'E2E database connection failed');
    assert.ok(!error.stack.includes(marker));
    return true;
  });
  let invoked = false;
  await assert.rejects(
    monitor.run(() => {
      invoked = true;
    }),
    /database connection failed/,
  );
  assert.equal(invoked, false);
  assert.equal(failures, 1);
  let cleaned = false;
  await boundedOperation(async () => {
    cleaned = true;
  }, 50);
  assert.equal(cleaned, true);
});

test('Idle error fences an operation queued for the next microtask', async () => {
  const pool = new EventEmitter();
  const monitor = watchPoolErrors([pool], () => {});
  let invoked = false;
  const pending = monitor.run(() => {
    invoked = true;
  });
  pool.emit('error', new Error('private fixture'));
  await assert.rejects(pending, /database connection failed/);
  assert.equal(invoked, false);
});

test('Load server-span diagnostics expose only bounded public route timings', async () => {
  const { summarizeLoadSpans } = await import('./e2e-runtime.mjs');
  const rows = [
    {
      event: 'http_span',
      route: '/v1/listings/:id/public',
      method: 'GET',
      status: 200,
      durationMs: 5,
      traceId: 'PRIVATE_TRACE',
    },
    {
      event: 'http_span',
      route: '/v1/listings/:id/public',
      method: 'GET',
      status: 200,
      durationMs: 401,
      body: 'PRIVATE_BODY',
    },
    {
      event: 'http_span',
      route: '/v1/auth/login',
      method: 'POST',
      status: 201,
      durationMs: 3000,
    },
    {
      event: 'http_span',
      route: '/v1/listings/:id/public',
      method: 'GET',
      status: 200,
      durationMs: -1,
    },
  ];
  const summary = summarizeLoadSpans(
    rows.map((r) => JSON.stringify(r)).join('\n') + '\nprivate raw error',
  );
  assert.deepEqual(summary, { count: 2, p95Ms: 401, maxMs: 401 });
  assert.equal(JSON.stringify(summary).includes('PRIVATE'), false);
  assert.deepEqual(summarizeLoadSpans('x'.repeat(1024 * 1024 + 1)), {
    count: 0,
    p95Ms: null,
    maxMs: null,
  });
});

test('Map server-span diagnostics count successful POST 201 responses', async () => {
  const { summarizeLoadSpans } = await import('./e2e-runtime.mjs');
  assert.deepEqual(
    summarizeLoadSpans(
      JSON.stringify({
        event: 'http_span',
        route: '/v1/search/map',
        method: 'POST',
        status: 201,
        durationMs: 42,
      }),
      '/v1/search/map',
    ),
    { count: 1, p95Ms: 42, maxMs: 42 },
  );
});

test('Slow-query diagnostics retain fixed query classes and numeric timings only', async () => {
  const { summarizeSlowQueries } = await import('./e2e-runtime.mjs');
  const input =
    'postgres | LOG: duration: 280.42 ms execute <unnamed>: SELECT l.* FROM listings l JOIN users u ON u.id=l.seller_id WHERE l.id=$1\nDETAIL: parameters: $1 = PRIVATE_ID\nLOG: duration: 100.25 ms execute <unnamed>: SELECT p.id,p.category_code,p.attributes,a.formatted FROM properties p\nLOG: duration: 120 ms execute <unnamed>: SELECT id,kind,variants FROM media WHERE listing_id=$1\nLOG: duration: 200 ms execute <unnamed>: SELECT PRIVATE_TOKEN FROM sessions';
  const summary = summarizeSlowQueries(input);
  assert.deepEqual(summary, [
    { query: 'visibility', count: 1, maxMs: 280.42 },
    { query: 'property', count: 1, maxMs: 100.25 },
    { query: 'media', count: 1, maxMs: 120 },
  ]);
  assert.equal(JSON.stringify(summary).includes('PRIVATE'), false);
});

test('media worker is tracked with the same bounded cleanup contract as other services', async () => {
  const child = new EventEmitter();
  const record = trackProcess(child, 'media-worker');
  child.emit('exit', 0, null);
  assert.equal((await record.completion).code, 0);
  assert.equal(record.label, 'media-worker');
  assert.throws(
    () => trackProcess(child, 'arbitrary'),
    /Invalid service label/,
  );
});

test('Playwright status logs exclude test data, errors, private paths and attachments', (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const reporter = new StatusReporter();
  const marker = 'PRIVATE_FIXTURE';
  reporter.onTestEnd(
    {
      id: 'a'.repeat(20) + '-' + 'b'.repeat(20),
      parent: { project: () => ({ name: 'chromium' }) },
      location: { file: marker + '/product.spec.ts', line: 42 },
      title: marker,
    },
    {
      status: 'timedOut',
      duration: 30000,
      startTime: new Date(0),
      error: { message: marker },
      attachments: [{ path: marker }],
      stdout: [marker],
    },
  );
  const output = JSON.stringify([log.mock.calls[0].arguments, reporter.tests]);
  assert.match(output, /product\.spec\.ts:42/);
  assert.match(output, /1970-01-01T00:00:00.000Z/);
  assert.match(output, /timedOut/);
  assert.ok(!output.includes(marker));
});

test('failed browser checks report coordinates and timings without exposing test values', (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const reporter = new StatusReporter();
  const file = '/PRIVATE_DATA/registration-onboarding.spec.ts';
  const location = { file, line: 335 };
  const secret = 'PRIVATE_DATA';
  const error = {
    message: 'expect(received) ' + secret + '\nExpected: 201\nReceived: 403\n',
    stack: secret,
  };
  reporter.onTestEnd(
    {
      id: 'a'.repeat(20) + '-' + 'b'.repeat(20),
      parent: { project: () => ({ name: 'ios-webkit' }) },
      location,
      title: secret,
    },
    {
      status: 'failed',
      startTime: new Date(0),
      duration: 300,
      error,
      annotations: [
        { type: 'api-timing', description: 'GET admin 500 135' },
        { type: 'api-timing', description: 'POST auth 201 24' },
        { type: 'api-timing', description: 'POST auth 201 24 ' + secret },
        { type: secret, description: secret },
      ],
      steps: [
        { location, category: secret, title: secret, duration: 120 },
        {
          category: 'hook',
          steps: [
            {
              category: 'expect',
              location: { file, line: 621 },
              title: secret,
              duration: 2,
              error,
            },
          ],
        },
        { category: 'pw:api', location: { file, line: 813 }, duration: 3 },
      ],
    },
  );
  const { failure } = reporter.tests[0];
  assert.deepEqual(failure.recentResponses, [
    'GET admin 500 135',
    'POST auth 201 24',
  ]);
  assert.deepEqual(failure.errors, ['GET admin 500 135']);
  assert.equal(failure.line, 621);
  assert.equal(failure.kind, 'assertion');
  assert.equal(failure.expected, 201);
  assert.equal(failure.received, 403);
  assert.deepEqual(failure.steps[1], {
    line: 621,
    category: 'expect',
    durationMs: 2,
    failed: true,
  });
  assert.ok(!JSON.stringify([log.mock.calls, reporter.tests]).includes(secret));
  assert.match(log.mock.calls[0].arguments[0], /line=621::/);
});

test('E2E gate requires all 410 distinct project results on one revision', (t) => {
  t.mock.method(console, 'log', () => {});
  const sha = 'a'.repeat(40);
  const summary = (lane) => {
    const { project, count } = lanes.find((entry) => entry.name === lane);
    return {
      sha,
      lane,
      project,
      stage: 'browser-regression',
      status: 'passed',
      cleanup: 'passed',
      tests: Array.from({ length: count }, (_, i) => ({
        project,
        id:
          'a'.repeat(20) +
          '-' +
          (i + (count === 17 ? 65 : 0)).toString(16).padStart(20, '0'),
        file: 'product.spec.ts',
        status: 'passed',
      })),
    };
  };
  const seen = [];
  verifyProjects(sha, (project) => {
    seen.push(project);
    return summary(project);
  });
  assert.equal(new Set(seen).size, 7);
  assert.equal(
    lanes.reduce((sum, l) => sum + l.count, 0),
    410,
  );
  assert.throws(
    () =>
      verifyProjects(sha, (lane) => {
        const data = summary(lane);
        if (lane === 'webkit-publications')
          data.tests[0].id = summary('webkit-main').tests[0].id;
        return data;
      }),
    /duplicate/,
  );
  for (const change of [
    (s) => (s.sha = 'b'.repeat(40)),
    (s) => (s.lane = 'wrong'),
    (s) => (s.cleanup = 'failed'),
    (s) => (s.status = 'failed'),
    (s) => s.tests.pop(),
    (s) => (s.tests[1] = s.tests[0]),
    (s) => (s.tests[0].project = 'unknown'),
    (s) => (s.tests[0].status = 'failed'),
    (s) => (s.tests[0].status = 'timedOut'),
    (s) => (s.tests[0].status = 'interrupted'),
    (s) => (s.tests[0].status = 'skipped'),
  ])
    assert.throws(() =>
      verifyProjects(sha, (project) => {
        const data = summary(project);
        change(data);
        return data;
      }),
    );
});

test('Only the original skip predicates survive a move inside the same spec', (t) => {
  t.mock.method(console, 'log', () => {});
  assert.deepEqual(
    projects.map((project) => permittedSkips(project).size),
    [13, 14, 14, 15, 13],
  );
  const skipped = (project, file, title) => {
    const reporter = new StatusReporter();
    reporter.onTestEnd(
      {
        id: 'a'.repeat(20) + '-' + 'b'.repeat(20),
        title,
        location: { file, line: 200 },
        parent: { project: () => ({ name: project }) },
      },
      { status: 'skipped', duration: 0, startTime: new Date(0) },
    );
    return permittedSkips(project).has(reporter.tests[0].skipId);
  };
  const touch = 'closing a freehand stroke applies the area directly';
  const promotion = 'owner spends promotion credits on a published listing';
  assert.equal(skipped('ios-webkit', 'map-area.spec.ts', touch), true);
  assert.equal(skipped('webkit', 'map-area.spec.ts', touch), false);
  assert.equal(
    skipped('ios-webkit', 'map-area.spec.ts', 'another test'),
    false,
  );
  assert.equal(
    skipped('firefox', 'owner-publication.spec.ts', promotion),
    true,
  );
  assert.equal(
    skipped('chromium', 'owner-publication.spec.ts', promotion),
    false,
  );
  assert.equal(
    skipped('firefox', 'owner-publication.spec.ts', 'another test'),
    false,
  );
});

test('CI collects each complete project and gates both release artifacts', () => {
  const workflow = parse(
    readFileSync(
      new URL('../../../.github/workflows/ci.yml', import.meta.url),
      'utf8',
    ),
  );
  const { browsers, checks } = workflow.jobs;
  assert.equal(browsers.strategy['fail-fast'], false);
  assert.deepEqual(
    browsers.strategy.matrix.include.map((row) => row.project).sort(),
    lanes.map(({ name }) => name).sort(),
  );
  assert.ok(
    browsers.steps.some((step) =>
      step.run?.includes('--project=${{ matrix.project }}'),
    ),
  );
  assert.equal(checks.needs, 'browsers');
  const gate = checks.steps.findIndex((step) =>
    step.run?.includes('node apps/api/scripts/e2e-projects.mjs'),
  );
  const publish = checks.steps.findIndex((step) =>
    step.uses?.startsWith('actions/upload-artifact@'),
  );
  assert.ok(gate > 0 && gate < publish);
  assert.equal(
    checks.steps[gate].env.BROWSER_RESULT,
    '${{ needs.browsers.result }}',
  );
  assert.equal(workflow.jobs['production-artifact'].needs, 'checks');
});
