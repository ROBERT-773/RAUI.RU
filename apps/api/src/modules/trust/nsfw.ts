import { createHash } from 'node:crypto';
import sharp from 'sharp';

const size = 224;
const threshold = 0.9;
const cacheLimit = 512;
const verdicts = new Map<string, boolean>();
const pending = new Map<string, Promise<boolean>>();

async function loadClassifier() {
  const [tf, { load }, { MobileNetV2Model }] = await Promise.all([
    import('@tensorflow/tfjs'),
    import('nsfwjs/core'),
    import('nsfwjs/models/mobilenet_v2'),
  ]);
  await tf.ready();
  // Only the weights bundled with the pinned npm package. No remote model URL.
  const model = await load('MobileNetV2', {
    modelDefinitions: [MobileNetV2Model],
  });
  return { tf, model };
}

let classifier: ReturnType<typeof loadClassifier> | undefined;

async function classify(bytes: Buffer) {
  const image = sharp(bytes, { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if ((metadata.pages ?? 1) !== 1) throw new Error('Expected a single image');
  const rgb = await image
    .rotate()
    .resize(size, size, { fit: 'fill' })
    .flatten({ background: 'white' })
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  classifier ??= loadClassifier().catch((error: unknown) => {
    classifier = undefined;
    throw error;
  });
  const { tf, model } = await classifier;
  const input = tf.tensor3d(new Uint8Array(rgb), [size, size, 3], 'int32');
  try {
    const results = await model.classify(input, 5);
    const expected = new Set(['Porn', 'Hentai', 'Sexy', 'Neutral', 'Drawing']);
    let score = 0;
    let total = 0;
    for (const { className, probability } of results) {
      if (
        !expected.delete(className) ||
        !Number.isFinite(probability) ||
        probability < 0 ||
        probability > 1
      )
        throw new Error('Invalid image classification');
      if (
        className === 'Porn' ||
        className === 'Hentai' ||
        className === 'Sexy'
      )
        score += probability;
      total += probability;
    }
    if (expected.size || Math.abs(total - 1) > 0.001)
      throw new Error('Incomplete image classification');
    return score >= threshold;
  } finally {
    input.dispose();
  }
}

// Never store image bytes in the completed cache, or treat a failed scan as clean.
export async function checkNsfw(bytes: Buffer): Promise<boolean> {
  const hash = createHash('sha256').update(bytes).digest('hex');
  const cached = verdicts.get(hash);
  if (cached !== undefined) return cached;
  const running = pending.get(hash);
  if (running) return running;
  const result = classify(bytes)
    .then((reject) => {
      if (verdicts.size >= cacheLimit)
        verdicts.delete(verdicts.keys().next().value!);
      verdicts.set(hash, reject);
      return reject;
    })
    .finally(() => pending.delete(hash));
  pending.set(hash, result);
  return result;
}
