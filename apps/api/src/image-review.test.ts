import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  containsPerson,
  classifyScene,
  sceneReport,
} from './modules/trust/people';
import { workerVerdict } from './modules/trust/image-inference';
import { recordVehicleHint } from './modules/trust/photo-observation';
import type { Sql } from './modules/database/database';
import { MockVision, reviewImage } from './modules/trust/image-review';
import { visibleFindings } from './modules/admin/moderation-findings';

test('gallery decisions respect the strict person threshold and priority', () => {
  assert.equal(containsPerson(0.6, 0.6), false);
  assert.equal(containsPerson(0.60001, 0), true);
  assert.equal(containsPerson(0, 0.61), true);
  assert.throws(() => containsPerson(NaN, 0.3));
  const detections = [
    {
      class: 'car',
      score: 0.9,
      bbox: [0, 0, 45, 65] as [number, number, number, number],
    },
  ];
  assert.equal(classifyScene(0.6, detections, 10000), 'safe');
  assert.equal(classifyScene(0.71, detections, 10000), 'person');
  assert.equal(
    classifyScene(
      0.2,
      [...detections, { ...detections[0]!, class: 'person' }],
      10000,
    ),
    'person',
  );
});

test('vehicles never trigger a refusal or mask another violation', () => {
  const item = (name: string, width: number, score = 1) => ({
    class: name,
    score,
    bbox: [0, 0, width, 100] as [number, number, number, number],
  });
  for (const name of ['car', 'truck', 'bus']) {
    const vehicle = item(name, 100);
    const scene = (...others: ReturnType<typeof item>[]) =>
      classifyScene(0, [vehicle, ...others], 10000);
    assert.equal(scene(), 'safe');
    assert.equal(scene(item('person', 20, 0.6)), 'safe');
    assert.equal(scene(item('person', 20, 0.61)), 'person');
    assert.equal(scene(item('cat', 14, 0.5)), 'off_topic');
    assert.equal(scene(item('bottle', 14), item('person', 5)), 'person');
    assert.equal(scene(item('microwave', 52)), 'off_topic');
  }
});

test('old vehicle flags are omitted without hiding active photo findings', () => {
  const person = { code: 'person', severity: 'review', confidence: 0.95 };
  const old = { ...person, code: 'vehicle' };
  assert.deepEqual(visibleFindings([old, person], 'photo'), [person]);
  assert.deepEqual(visibleFindings([old], 'both'), []);
});

test('only safe photos get the highest vehicle confidence and old worker replies still work', () => {
  const item = (name: string, score: number) => ({
    class: name,
    score,
    bbox: [0, 0, 50, 50] as [number, number, number, number],
  });
  const car = item('car', 0.84);
  const review = (...items: ReturnType<typeof item>[]) =>
    workerVerdict(sceneReport(0, items, 10000));
  assert.deepEqual(review(car, item('truck', 0.71)), {
    violation: null,
    vehicleConfidence: 0.84,
  });
  assert.deepEqual(review(item('bus', 0.5)), {
    violation: null,
    vehicleConfidence: 0.5,
  });
  assert.deepEqual(review(item('car', 0.49)), { violation: null });
  assert.deepEqual(review(car, item('person', 0.7)), { violation: 'person' });
  assert.deepEqual(review(car, item('bottle', 0.8)), {
    violation: 'off_topic',
  });
  assert.deepEqual(workerVerdict('explicit_image'), {
    violation: 'explicit_image',
  });
  assert.deepEqual(workerVerdict('vehicle'), { violation: null });
  assert.deepEqual(workerVerdict('safe'), { violation: null });
  assert.equal(
    workerVerdict({ scene: 'other', vehicleConfidence: 0.91 }),
    undefined,
  );
  assert.equal(workerVerdict('error'), undefined);
});

test('vehicle hint is private, with no safety event or publication side effect', async () => {
  const recorded: unknown[][] = [];
  const sql = {
    query: async (statement: string, params: unknown[]) => {
      assert.match(statement, /INSERT INTO audit_events/);
      assert.match(statement, /media\.vehicle_observed/);
      assert.doesNotMatch(
        statement,
        /listing_history|trust_assessments|moderation_cases|users|strikes/,
      );
      recorded.push(params);
    },
  } as unknown as Sql;
  for (const score of [undefined, 0.49, NaN, Infinity, 1.1])
    await recordVehicleHint(sql, 'invalid', score);
  await recordVehicleHint(sql, 'media-id', 0.836);
  assert.deepEqual(recorded, [['media-id', 0.836]]);
});

test('reject unrelated close-ups without rejecting an appliance in a kitchen', () => {
  const item = (name: string, width = 80) => ({
    class: name,
    score: 0.9,
    bbox: [0, 0, width, width] as [number, number, number, number],
  });
  for (const name of ['cat', 'dog', 'bottle', 'pizza', 'microwave'])
    assert.equal(classifyScene(0.2, [item(name)], 10000), 'off_topic');
  assert.equal(
    classifyScene(0.2, [item('microwave', 30), item('sink')], 10000),
    'safe',
  );
  assert.equal(
    classifyScene(0.2, [item('chair'), item('cat', 10)], 10000),
    'safe',
  );
});

test('provider failures cannot approve an upload and a benign fixture exercises the mock', async () => {
  const image = await sharp({
    create: { width: 480, height: 480, channels: 3, background: '#0099dd' },
  })
    .png()
    .toBuffer();
  const mock = new MockVision(createHash('sha256').update(image).digest('hex'));
  assert.equal(await reviewImage(image, 'room.png', mock), 'extremism');
  assert.equal(
    await reviewImage(image, 'Screenshot 2026.png', new MockVision()),
    'off_topic',
  );
  assert.equal(
    await reviewImage(image, 'room.png', { review: async () => 'prohibited' }),
    'prohibited_image',
  );
  await assert.rejects(
    reviewImage(image, 'room.png', {
      review: async () => {
        throw Error('timeout');
      },
    }),
    { status: 503 },
  );
});
