import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { checkNsfw } from './modules/trust/nsfw';

test('local NSFW model accepts a synthetic image, keeps its backend and releases input tensors', async () => {
  const tf = await import('@tensorflow/tfjs');
  await tf.ready();
  const backend = tf.getBackend();
  const render = (width: number) =>
    sharp({
      create: {
        width,
        height: 128,
        channels: 3,
        background: '#367aaf',
      },
    })
      .png()
      .toBuffer();
  const bytes = await render(160);
  assert.deepEqual(
    await Promise.all([checkNsfw(bytes), checkNsfw(Buffer.from(bytes))]),
    [false, false],
  );
  const allocated = tf.memory().numTensors;
  assert.equal(await checkNsfw(bytes), false);
  assert.equal(await checkNsfw(await render(161)), false);
  assert.equal(tf.memory().numTensors, allocated);
  assert.equal(tf.getBackend(), backend);
});

test('undecodable images never return a clean or a prohibited verdict', async () => {
  for (let attempt = 0; attempt < 2; attempt++)
    await assert.rejects(checkNsfw(Buffer.from('not an image')));
});
