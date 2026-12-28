import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

export const projects = [
  'chromium',
  'firefox',
  'webkit',
  'ios-webkit',
  'android-chromium',
];

// Keep CI receipts safe even when a new test title contains fixture data.
function skipId(file, title) {
  return createHash('sha256')
    .update(JSON.stringify([file, title]))
    .digest('hex');
}

// The original 13 fixture conditions per project plus four device conditions.
// A fixture may start running, but that does not grant another test a skip.
export function permittedSkips(project) {
  const conditions = {
    'email-code-sign-in.spec.ts': [
      'email code opens the agent cabinet when SMS is unavailable (existing account)',
      'email code opens the agent cabinet when SMS is unavailable (new signup)',
      'email code opens the buyer cabinet when SMS is unavailable (new signup)',
      'email code opens the owner cabinet when SMS is unavailable (new signup)',
      'an existing agent requests a fresh code from their profile and chooses a new password',
      'forgotten password confirms the email code, saves a password and opens the existing agent cabinet',
      'an explicitly requested email link reaches the anonymous reset endpoint when mail is configured',
    ],
    'phone-sign-in.spec.ts': [
      'a guest can choose password sign-in when SMS is available',
      'verified phone signs in to the existing cabinet',
      'new phone opens profile setup without granting publication approval',
    ],
    'staff-two-factor.spec.ts': [
      'staff enrolls in the browser and a separate session remains locked',
    ],
    'visitor-statistics.spec.ts': [
      'consent, retry, SPA sections and revocation use only sanitized data',
      'the real SDK constructs sanitized pageview and goal requests inside the sandbox',
    ],
  };
  if (['firefox', 'webkit', 'ios-webkit'].includes(project))
    conditions['owner-publication.spec.ts'] = [
      'owner spends promotion credits on a published listing',
    ];
  if (project === 'ios-webkit')
    conditions['map-area.spec.ts'] = [
      'closing a freehand stroke applies the area directly',
    ];
  return new Set(
    Object.entries(conditions).flatMap(([file, titles]) =>
      titles.map((title) => skipId(file, title)),
    ),
  );
}

// CI captures only a test locator, status and duration. No titles, error bodies,
// stdout, request content, environment snapshots, traces or screenshots.
export default class StatusReporter {
  tests = [];
  printsToStdio() {
    return true;
  }
  onTestEnd(test, result) {
    const project = test.parent.project().name;
    const file = basename(test.location.file);
    if (
      !projects.includes(project) ||
      !/^[a-z-]+\.spec\.ts$/.test(file) ||
      !/^[a-f0-9]{20}-[a-f0-9]{20}$/.test(test.id) ||
      !Number.isInteger(test.location.line) ||
      !Number.isInteger(result.duration) ||
      !['passed', 'skipped', 'failed', 'timedOut', 'interrupted'].includes(
        result.status,
      )
    )
      throw new Error('Unknown Playwright result');
    const row = {
      project,
      id: test.id,
      file,
      line: test.location.line,
      status: result.status,
      startedAt: result.startTime.toISOString(),
      durationMs: result.duration,
    };
    if (row.status === 'skipped') row.skipId = skipId(file, test.title);
    this.tests.push(row);
    const message = [
      row.startedAt,
      project,
      file + ':' + row.line,
      row.id,
      row.status,
      row.durationMs + 'ms',
    ].join(' ');
    if (row.status === 'passed' || row.status === 'skipped')
      console.log(message);
    else
      console.error(
        '::error file=apps/web/e2e/' +
          file +
          ',line=' +
          row.line +
          '::' +
          message,
      );
  }
  onError() {
    console.error('Playwright runner error at ' + new Date().toISOString());
  }
  onEnd() {
    writeFileSync(process.env.RAUI_E2E_RESULTS, JSON.stringify(this.tests));
  }
}

export function checkProject(project, tests) {
  const skips = permittedSkips(project);
  if (
    !projects.includes(project) ||
    tests.length !== 82 ||
    new Set(tests.map((t) => t.id)).size !== 82
  )
    throw new Error('Incomplete or duplicate E2E inventory');
  for (const test of tests) {
    if (
      test.project !== project ||
      !/^[a-f0-9]{20}-[a-f0-9]{20}$/.test(test.id)
    )
      throw new Error('Unexpected E2E project or test identity');
    if (test.status === 'passed') continue;
    if (test.status !== 'skipped' || !skips.delete(test.skipId))
      throw new Error(
        'Failed, interrupted or unexpectedly skipped E2E test ' +
          project +
          ' ' +
          test.id,
      );
  }
}

export function verifyProjects(sha, read) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Missing source revision');
  for (const project of projects) {
    const summary = read(project);
    if (
      summary.sha !== sha ||
      summary.project !== project ||
      summary.status !== 'passed' ||
      summary.cleanup !== 'passed' ||
      summary.stage !== 'browser-regression'
    )
      throw new Error(
        'Missing successful E2E project on this revision: ' + project,
      );
    checkProject(project, summary.tests);
    const passed = summary.tests.filter((t) => t.status === 'passed').length;
    console.log(
      project,
      passed,
      'passed,',
      summary.tests.length - passed,
      'skipped',
    );
  }
  console.log('Verified 410 Playwright results on', sha);
}

if (import.meta.main)
  verifyProjects(process.env.RAUI_E2E_SHA, (project) =>
    JSON.parse(
      readFileSync(resolve('.cache/e2e/received', project + '.json'), 'utf8'),
    ),
  );
