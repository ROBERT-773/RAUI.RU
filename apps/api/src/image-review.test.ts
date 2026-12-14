import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { containsPerson, classifyScene } from './modules/trust/people';
import { MockVision, reviewImage } from './modules/trust/image-review';
import { parkingSale } from './modules/trust/publication-policy';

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
  assert.equal(classifyScene(0.6, detections, 10000), 'vehicle');
  assert.equal(classifyScene(0.71, detections, 10000), 'person');
  assert.equal(
    classifyScene(
      0.2,
      [...detections, { ...detections[0]!, class: 'person' }],
      10000,
    ),
    'person',
  );
  assert.equal(parkingSale('parking', 'sale'), true);
  assert.equal(parkingSale('parking', 'long_rent'), false);
  assert.equal(parkingSale('apartment', 'sale'), false);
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
