import { measureLoad, readLoadJson } from './load.mjs';
import { Pool } from 'pg';
import { createLoopbackLoadClients } from './load-transport.mjs';
import { randomUUID, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  rm,
  writeFile,
  readFile,
  stat,
} from 'node:fs/promises';
import {
  fixturePhone,
  trackProcess,
  waitService,
  terminate,
  boundedOperation,
  watchPoolErrors,
  summarizeLoadSpans,
} from './e2e-runtime.mjs';
import { resolve } from 'node:path';
import { projects, lanes, checkProject } from './e2e-projects.mjs';
let stage = 'initialization';
async function run() {
  const source = new URL(process.env.DATABASE_URL ?? '');
  if (
    !['localhost', '127.0.0.1'].includes(source.hostname) ||
    process.env.NODE_ENV === 'production'
  )
    throw new Error('E2E requires local DB');
  const fixturePassword = randomBytes(24).toString('base64url');
  const [
    { migrate },
    { passwordHash },
    { SearchIndex },
    { documentOf },
    { recordRegistrationAcceptance, registrationDocumentVersions },
  ] = await Promise.all([
    import('../dist/modules/database/migrate.js'),
    import('../dist/common/security.js'),
    import('../dist/modules/search/index.js'),
    import('../dist/modules/search/search.js'),
    import('../dist/modules/auth/registration-acceptance.js'),
  ]);
  let failed = false;
  let cleanupFailed = false;
  const precreated = process.env.RAUI_E2E_PRECREATED_DATABASE;
  const selections = process.argv
    .slice(2)
    .filter((arg) => arg.startsWith('--project'));
  const lane = selections[0]?.slice('--project='.length);
  const selection = lanes.find(({ name }) => name === lane);
  // Local runs can also execute a complete, unsplit WebKit project.
  const project = selection?.project ?? lane;
  const loadOnly = process.argv.includes('--load-only');
  if (
    selections.length &&
    (selections[0] !== '--project=' + lane ||
      !projects.includes(project) ||
      selections.length !== 1)
  )
    throw new Error('Unknown or duplicate browser project');
  const matrix = process.argv.includes('--publication-matrix');
  const publicationOnly = matrix || process.argv.includes('--publication-only');
  const publicationPreflight = process.argv.includes('--publication-preflight');
  const onboardingOnly = process.argv.includes('--onboarding-only');
  const recoveryControls = process.argv.includes('--recovery-controls-only');
  const staffTotpOnly = process.argv.includes('--staff-totp-only');
  if (
    [
      publicationOnly,
      publicationPreflight,
      onboardingOnly,
      staffTotpOnly,
      recoveryControls,
      project,
      loadOnly,
    ].filter(Boolean).length > 1
  )
    throw new Error('Select one focused E2E scenario');
  const focusedSpecs =
    publicationOnly || publicationPreflight
      ? ['e2e/owner-publication.spec.ts']
      : onboardingOnly
        ? ['e2e/registration-onboarding.spec.ts']
        : staffTotpOnly
          ? ['e2e/staff-two-factor.spec.ts']
          : recoveryControls
            ? ['e2e/registration-appearance.spec.ts']
            : [];
  if (
    precreated !== undefined &&
    (!/^raui_test_[a-f0-9]{16}$/.test(precreated) ||
      source.pathname !== '/' + precreated)
  )
    throw new Error('Invalid precreated E2E database');
  const name = precreated ?? 'raui_test_' + randomBytes(8).toString('hex'),
    admin = new Pool({
      connectionString: source.toString(),
      connectionTimeoutMillis: 3000,
      statement_timeout: 30000,
      query_timeout: 35000,
    });
  source.pathname = '/' + name;
  const pool = new Pool({
    connectionString: source.toString(),
    connectionTimeoutMillis: 3000,
    statement_timeout: 30000,
    query_timeout: 35000,
  });
  const monitor = watchPoolErrors([admin, pool], () => {
    failed = true;
  });
  // A single checkout can run the five isolated projects concurrently.
  const webPort = 3100 + (projects.indexOf(project) + 1) * 2;
  const webOrigin = 'http://127.0.0.1:' + webPort;
  const apiOrigin = 'http://127.0.0.1:' + (webPort + 1);
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: source.toString(),
    OPENSEARCH_ALIAS: name.replaceAll('_', '-'),
    API_PORT: String(webPort + 1),
    WEB_ORIGIN: webOrigin,
    API_INTERNAL_URL: apiOrigin,
    SITE_URL: webOrigin,
    E2E_BASE_URL: webOrigin,
    E2E_STAFF_TOTP: staffTotpOnly ? 'true' : 'false',
    STAFF_TOTP_REQUIRED: staffTotpOnly ? 'true' : 'false',
    STAFF_TOTP_ENCRYPTION_KEY: staffTotpOnly
      ? randomBytes(32).toString('hex')
      : undefined,
  };
  process.env.OPENSEARCH_ALIAS = env.OPENSEARCH_ALIAS;
  const index = new SearchIndex(),
    children = [];
  const directory = resolve('../../.cache', lane ? 'e2e/' + lane : '.');
  const sha = process.env.RAUI_E2E_SHA;
  if (sha !== undefined && !/^[a-f0-9]{40}$/.test(sha))
    throw new Error('Invalid source revision');
  let tests;
  stage = 'fixtures';
  let databaseCreated = false;
  let privateDirectory;
  const started = Date.now();
  function start(args, cwd, label) {
    const child = spawn(process.execPath, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const record = trackProcess(child, label.replace('e2e-', ''));
    const log = createWriteStream(resolve(directory, label + '.log'));
    record.logCompletion = new Promise((resolve) => {
      log.once('finish', resolve);
      log.once('error', () => {
        record.logFailed = true;
        resolve();
      });
    });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.once('close', () => log.end());
    children.push(record);
    return child;
  }
  try {
    await mkdir(directory, { recursive: true });
    privateDirectory = await mkdtemp(
      resolve(directory, 'product-e2e-private-'),
    );
    env.LOCAL_PRIVATE_DIR = privateDirectory;
    // Exercise the real link controls without sending a message. Only this
    // focused fixture advertises the link. No external provider is configured.
    env.E2E_RECOVERY_LINK = recoveryControls ? 'true' : 'false';
    env.VERIFICATION_GATEWAY_URL = recoveryControls
      ? 'https://127.0.0.1:1'
      : undefined;
    env.VERIFICATION_GATEWAY_TOKEN = recoveryControls
      ? randomBytes(32).toString('hex')
      : undefined;
    env.RESET_SMTP_ENABLED = 'false';
    env.PHONE_OTP_ENABLED = 'false';
    // Resource allocation must settle before cleanup can decide ownership.
    // An idle error is sticky but cannot race successful CREATE registration.
    stage = 'fixture-database';
    if (!precreated) {
      await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
      databaseCreated = true;
    }
    const {
      rows: [database],
    } = await monitor.run(() =>
      pool.query(
        "SELECT current_database() AS name, NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public') AS empty",
      ),
    );
    if (database?.name !== name || !database.empty)
      throw new Error('E2E database isolation unavailable');
    stage = 'fixture-migrations';
    await monitor.run(() => migrate(pool));
    stage = 'fixture-records';
    const seller = randomUUID(),
      buyer = randomUUID();
    let fixturePhoneNumber = 1;
    const publicationScenarios =
      publicationOnly || !focusedSpecs.length
        ? [
            'retry-before',
            'retry-after',
            'new_build-sale',
            'apartment-sale',
            'aparthotel-sale',
            'aparthotel-short_rent',
            'townhouse-short_rent',
            'room-short_rent',
            'land-sale',
            'land-long_rent',
            'house-sale',
            'house-long_rent',
            'commercial-sale',
            'commercial-long_rent',
            'apartment-long_rent',
            'apartment-short_rent',
            'room-long_rent',
            'room-sale',
            'parking-sale',
            'parking-long_rent',
            'house-short_rent',
            'townhouse-sale',
            'townhouse-long_rent',
            'aparthotel-long_rent',
            'commercial-land-long_rent',
          ]
        : [];
    if (publicationScenarios.length) env.RAUI_E2E_SCENARIO_AGENTS = 'true';
    for (const [id, email, role, verified = true] of [
      [seller, 'seller@e2e.test', 'owner'],
      [buyer, 'buyer@e2e.test', 'buyer'],
      [randomUUID(), 'outsider@e2e.test', 'buyer'],
      [randomUUID(), 'admin@e2e.test', 'admin'],
      [randomUUID(), 'unverified@e2e.test', 'owner', false],
      // Keep quota journeys isolated from legacy catalog listings and from
      // each browser's three-publications-per-month counter.
      ...[
        'chromium',
        'firefox',
        'webkit',
        'ios-webkit',
        'android-chromium',
      ].flatMap((project) => [
        [randomUUID(), `quota-${project}@e2e.test`, 'owner'],
        [randomUUID(), `draft-limit-${project}@e2e.test`, 'owner'],
        [randomUUID(), `agency-${project}@e2e.test`, 'agency'],
        [randomUUID(), `developer-${project}@e2e.test`, 'developer'],
        [randomUUID(), `agent-${project}@e2e.test`, 'agent'],
        ...publicationScenarios.map((scenario) => [
          randomUUID(),
          `agent-${scenario}-${project}@e2e.test`,
          'agent',
        ]),
        ...(staffTotpOnly
          ? [[randomUUID(), `staff-${project}@e2e.test`, 'admin']]
          : []),
      ]),
    ])
      await monitor.run(async () => {
        const phone =
          verified && ['owner', 'agent', 'agency'].includes(role)
            ? fixturePhone(fixturePhoneNumber++)
            : null;
        await pool.query(
          'INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at,phone) VALUES($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END,CASE WHEN $6 THEN now() END,$7)',
          [
            id,
            email,
            await passwordHash(fixturePassword),
            'Тестовый пользователь',
            role,
            verified,
            phone,
          ],
        );
        await recordRegistrationAcceptance(pool, id, {
          ...registrationDocumentVersions,
          termsAccepted: true,
          privacyAcknowledged: true,
        });
      });
    const fixtureListingIds = [];
    for (const [price, lon, lat, rooms] of [
      [10000000, 37.61, 55.75, 2],
      [20000000, 37.7, 55.8, 3],
    ]) {
      const id = randomUUID(),
        address = randomUUID(),
        property = randomUUID(),
        listingSource = randomUUID();
      await monitor.run(async () =>
        pool.query(
          "INSERT INTO addresses(id,formatted,locality,district,point,region_code) VALUES($1,'Москва, Тверская','Москва','Центр',ST_SetSRID(ST_MakePoint($2,$3),4326),'moscow')",
          [address, lon, lat],
        ),
      );
      await monitor.run(async () =>
        pool.query(
          "INSERT INTO properties(id,created_by,category_code,address_id,attributes) VALUES($1,$2,'apartment',$3,$4)",
          [property, seller, address, { area: 50, rooms, elevator: true }],
        ),
      );
      await monitor.run(async () =>
        pool.query("INSERT INTO listing_sources(id,kind) VALUES($1,'direct')", [
          listingSource,
        ]),
      );
      await monitor.run(async () =>
        pool.query(
          "INSERT INTO listings(id,property_id,source_id,seller_id,deal_type,price,title,status,published_at) VALUES($1,$2,$3,$4,'sale',$5,$6,'published',now())",
          [
            id,
            property,
            listingSource,
            seller,
            price,
            'Квартира ' + rooms + ' комнаты',
          ],
        ),
      );
      fixtureListingIds.push(id);
    }
    stage = 'fixture-index';
    await monitor.run(() => index.initialize());
    const rows = (
      await monitor.run(async () =>
        pool.query('SELECT * FROM public_search_listings'),
      )
    ).rows;
    for (const row of rows)
      await monitor.run(() => index.write(row.id, '1', documentOf(row)));
    await monitor.run(() =>
      index.request('/' + index.alias + '/_refresh', 'POST'),
    );
    stage = 'fixture-services';
    start(['dist/main.js'], process.cwd(), 'e2e-api');
    start(['dist/worker.js'], process.cwd(), 'e2e-media-worker');
    start(['dist/search-worker.js'], process.cwd(), 'e2e-search-worker');
    start(
      [
        'node_modules/next/dist/bin/next',
        'start',
        '--port',
        String(webPort),
        '--hostname',
        '127.0.0.1',
      ],
      resolve('../web'),
      'e2e-web',
    );
    stage = 'service-readiness';
    for (const url of [apiOrigin + '/health', webOrigin + '/health']) {
      await monitor.run(() => waitService(url, children));
    }
    if (!focusedSpecs.length) {
      stage = 'fixture-regional-search';
      await monitor.run(async () => {
        const response = await fetch(apiOrigin + '/v1/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            regionCode: 'moscow',
            category: 'apartment',
            dealType: 'sale',
            limit: 20,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (response.status !== 201)
          throw new Error('Regional search fixture request failed');
        const { items } = await readLoadJson(response);
        if (
          !Array.isArray(items) ||
          !fixtureListingIds.every((id) => items.some((item) => item.id === id))
        )
          throw new Error('Seeded Moscow listings are missing from search');
      });
    }
    if (!focusedSpecs.length && !project) {
      stage = 'load-authentication';
      const authentication = await monitor.run(async () => {
        const response = await fetch(apiOrigin + '/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'buyer@e2e.test',
            password: fixturePassword,
            transport: 'bearer',
          }),
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        });
        if (response.status !== 201)
          throw new Error('Load fixture login failed');
        const login = await readLoadJson(response);
        if (login.user?.id !== buyer || typeof login.sessionToken !== 'string')
          throw new Error('Load fixture identity failed');
        const sessionsResponse = await fetch(apiOrigin + '/v1/auth/sessions', {
          headers: { Authorization: 'Bearer ' + login.sessionToken },
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        });
        if (sessionsResponse.status !== 200)
          throw new Error('Load fixture session failed');
        const sessions = await readLoadJson(sessionsResponse);
        if (!Array.isArray(sessions) || sessions.length !== 1)
          throw new Error('Load fixture session inventory failed');
        return {
          token: login.sessionToken,
          buyerId: buyer,
          sessionId: sessions[0].id,
          listingIds: rows.map((row) => row.id),
        };
      });
      stage = 'load';
      const clients = createLoopbackLoadClients();
      try {
        await monitor.run(() =>
          measureLoad(
            apiOrigin,
            rows[0].id,
            resolve(directory, 'phase4d-load.json'),
            authentication,
            { fetch: clients.fetch },
          ),
        );
      } finally {
        clients.close();
      }
    }
    if (!loadOnly) stage = 'browser-regression';
    const browserArguments = [
      'node_modules/@playwright/test/cli.js',
      'test',
      ...focusedSpecs,
    ];
    if (project) {
      env.RAUI_E2E_ALL_PROJECTS = 'true';
      browserArguments.push(
        '--project=' + project,
        '--forbid-only',
        ...(selection?.args ?? []),
        '--output=' + resolve(directory, 'playwright-results'),
      );
    }
    if (matrix) {
      env.RAUI_E2E_MATRIX = '1';
      const size = process.argv
        .find((arg) => arg.startsWith('--viewport='))
        ?.split('=')[1];
      if (size) {
        if (!['320', '390', '1280'].includes(size))
          throw Error('Unsupported viewport');
        env.RAUI_E2E_VIEWPORT = size;
      }
      const sample = process.argv.includes('--sample');
      const mobileTerms = process.argv.includes('--step7-mobile');
      const scenario = process.argv
        .find((arg) => arg.startsWith('--scenario='))
        ?.slice('--scenario='.length);
      if (
        scenario !== undefined &&
        !/^[a-z_]+:(sale|long_rent|short_rent)$/.test(scenario)
      )
        throw Error('Expected --scenario=category:mode');
      if (process.argv.includes('--through-publication'))
        env.RAUI_E2E_PUBLICATION_APPROVAL = '1';
      if (mobileTerms) env.RAUI_E2E_ALL_PROJECTS = 'true';
      browserArguments.push(
        ...(mobileTerms
          ? ['--project=ios-webkit', '--project=android-chromium']
          : ['--project=chromium']),
        '--grep',
        scenario
          ? 'matrix ' + scenario.replace(':', ' ') + '$'
          : mobileTerms
            ? 'matrix apartment (sale|long_rent|short_rent)$'
            : sample
              ? '^.*matrix (apartment sale|apartment long_rent|commercial long_rent|land sale)$'
              : 'matrix ',
        // The seller, reviewer and guest share one loopback address. Run one
        // complete publication at a time with the normal request limits.
        env.RAUI_E2E_PUBLICATION_APPROVAL === '1'
          ? '--workers=1'
          : '--workers=2',
        '--fully-parallel',
        '--timeout=100000',
      );
    }
    if (recoveryControls) {
      env.RAUI_E2E_ALL_PROJECTS = 'true';
      browserArguments.push(
        '--grep',
        'compact public home and password recovery',
      );
    }
    if (publicationPreflight)
      browserArguments.push(
        '--project=chromium',
        '--grep',
        'owner saves a draft|recovers the first address|owner keeps ten saved drafts',
      );
    if (process.argv.includes('--photo-journey')) {
      if (!publicationOnly || matrix)
        throw new Error('Use --photo-journey with --publication-only');
      env.RAUI_E2E_ALL_PROJECTS = 'true';
      browserArguments.push(
        '--project=android-chromium',
        '--project=ios-webkit',
        '--grep',
        'gallery overflow|phone photo controls|seller resumes one draft|returning to inventory keeps|checks the same submission|opens the photo stage',
        '--workers=2',
      );
    }
    if (
      publicationOnly &&
      precreated &&
      process.env.RAUI_E2E_TWO_PROJECT_WORKERS === 'true'
    )
      browserArguments.push('--workers=2');
    if (publicationOnly && precreated) {
      const selectedCases = process.env.RAUI_E2E_PUBLICATION_PENDING_ID;
      if (selectedCases) {
        if (!/^[\da-f]{16}$/.test(selectedCases))
          throw new Error('Invalid isolated test selection identifier');
        browserArguments.push(
          '--last-failed',
          '--last-failed-file',
          resolve(
            directory,
            'publication-e2e-pending-' + selectedCases + '.json',
          ),
        );
      } else if (process.env.RAUI_E2E_RERUN_PUBLICATION_FAILURES === 'true') {
        browserArguments.push('--last-failed');
      }
    }
    if ((publicationOnly || publicationPreflight) && precreated) {
      browserArguments.push('--reporter=list,json');
      env.PLAYWRIGHT_JSON_OUTPUT_FILE = resolve(
        directory,
        'publication-e2e-reporter-' + name + '.json',
      );
    }
    if (!loadOnly) {
      const safeReport = project || process.env.GITHUB_ACTIONS === 'true';
      if (safeReport) {
        env.RAUI_E2E_RESULTS = resolve(privateDirectory, 'statuses.json');
        browserArguments.push('--reporter=../api/scripts/e2e-projects.mjs');
      }
      const child = spawn(process.execPath, browserArguments, {
        cwd: resolve('../web'),
        env: { ...env, RAUI_E2E_FIXTURE_PASSWORD: fixturePassword },
        stdio: 'inherit',
      });
      const browser = trackProcess(child, 'browser');
      children.push(browser);
      const result = await monitor.run(() => browser.completion);
      process.exitCode = result.code ?? 1;
      failed = failed || process.exitCode !== 0;
      if (safeReport) {
        tests = JSON.parse(await readFile(env.RAUI_E2E_RESULTS, 'utf8'));
        if (project) checkProject(project, tests, selection?.count);
        if (publicationPreflight || staffTotpOnly || recoveryControls) {
          const expected = publicationPreflight
            ? ['chromium', 'chromium', 'chromium']
            : projects;
          if (
            tests.length !== expected.length ||
            tests.some((t) => t.status !== 'passed') ||
            tests
              .map((t) => t.project)
              .sort()
              .join() !== [...expected].sort().join()
          )
            throw new Error('Incomplete browser acceptance');
        }
      }
    }
    if (
      children
        .filter((record) => record.label !== 'browser')
        .some((record) => record.outcome || record.logFailed)
    )
      failed = true;
  } catch (error) {
    failed = true;
    if (/^[A-Z0-9]{5,20}$/.test(error?.code ?? ''))
      console.error('E2E failure code: ' + error.code);
    if (/^[a-z][a-z0-9_]{0,62}$/.test(error?.constraint ?? ''))
      console.error('E2E constraint: ' + error.constraint);
    // Bounded identifiers only: no URLs, credentials, private rows or raw errors.
    if (process.env.GITHUB_ACTIONS === 'true')
      console.error(`::error title=E2E preflight::Failed stage: ${stage}`);
  } finally {
    const stopped = await Promise.allSettled(
      children.map((record) => terminate(record)),
    );
    if (
      stopped.some((result) => result.status === 'rejected') ||
      children.some((record) => record.logFailed)
    )
      cleanupFailed = true;
    if (failed && stage === 'load') {
      try {
        const logPath = resolve(directory, 'e2e-api.log');
        if ((await stat(logPath)).size <= 1024 * 1024) {
          const log = await readFile(logPath, 'utf8');
          for (const [scenario, route] of [
            ['catalog', '/v1/categories'],
            ['search', '/v1/search'],
            ['public-detail', '/v1/listings/:id/public'],
            ['map', '/v1/search/map'],
            ['auth-me', '/v1/auth/me'],
            ['auth-sessions', '/v1/auth/sessions'],
          ]) {
            const timing = summarizeLoadSpans(log, route);
            console.error(
              `::notice title=Load server spans::${scenario} count=${timing.count} p95Ms=${timing.p95Ms ?? 'unavailable'} maxMs=${timing.maxMs ?? 'unavailable'}`,
            );
          }
        }
      } catch {
        /* Diagnostics cannot replace the original failed gate. */
      }
    }
    try {
      await index.request('/' + index.alias + '-*', 'DELETE');
    } catch {
      cleanupFailed = true;
    }
    try {
      await boundedOperation(() => pool.end(), 5000);
    } catch {
      cleanupFailed = true;
    }
    try {
      if (databaseCreated)
        await boundedOperation(
          () => admin.query(`DROP DATABASE "${name}" WITH (FORCE)`),
          10000,
        );
    } catch {
      cleanupFailed = true;
    }
    try {
      await boundedOperation(() => admin.end(), 5000);
    } catch {
      cleanupFailed = true;
    }
    try {
      if (privateDirectory)
        await rm(privateDirectory, { recursive: true, force: true });
    } catch {
      cleanupFailed = true;
    }
    await writeFile(
      resolve(
        directory,
        lane
          ? lane + '.json'
          : publicationOnly
            ? 'publication-e2e-summary.json'
            : publicationPreflight
              ? 'publication-preflight-e2e-summary.json'
              : onboardingOnly
                ? 'onboarding-e2e-summary.json'
                : staffTotpOnly
                  ? 'staff-totp-e2e-summary.json'
                  : recoveryControls
                    ? 'recovery-controls-e2e-summary.json'
                    : 'phase4d-e2e-summary.json',
      ),
      JSON.stringify(
        {
          version: 1,
          sha,
          project,
          lane,
          tests,
          stage,
          status: failed || cleanupFailed ? 'failed' : 'passed',
          cleanup: cleanupFailed ? 'failed' : 'passed',
          durationMs: Date.now() - started,
          processes: children.map(({ label, outcome }) => ({
            label,
            ...outcome,
          })),
        },
        null,
        2,
      ),
    );
  }
  if (failed || cleanupFailed)
    throw new Error(
      `E2E failed at stage: ${stage}; cleanup: ${cleanupFailed ? 'failed' : 'passed'}`,
    );
}
try {
  await run();
} catch {
  if (process.env.GITHUB_ACTIONS === 'true')
    console.error(`::error title=E2E preflight::Failed stage: ${stage}`);
  console.error(
    stage === 'initialization'
      ? 'E2E initialization failed'
      : `E2E failed at stage: ${stage}`,
  );
  process.exitCode = 1;
}
