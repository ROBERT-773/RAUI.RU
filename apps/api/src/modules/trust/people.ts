import * as tf from '@tensorflow/tfjs';
import { setThreadsCount, setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import * as coco from '@tensorflow-models/coco-ssd';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';

const models = join(dirname(require.resolve('@vladmandic/human')), '../models');
const threshold = 0.6;
async function loadGraph(name: 'blazeface') {
  const [json, bin] = await Promise.all([
    readFile(join(models, name + '.json'), 'utf8'),
    readFile(join(models, name + '.bin')),
  ]);
  const manifest: tf.io.ModelJSON = JSON.parse(json);
  return tf.loadGraphModel(
    tf.io.fromMemory({
      modelTopology: manifest.modelTopology,
      weightSpecs: manifest.weightsManifest.flatMap((group) => group.weights),
      weightData: new Uint8Array(bin).buffer,
      ...(manifest.signature && { signature: manifest.signature }),
    }),
  );
}
const cocoPath = 'raui://local/coco-ssd';
const root = existsSync(join(__dirname, '../../../package.json'))
  ? '../../..'
  : '../../../..';
const directory = join(__dirname, root, '.cache/coco-ssd');
// A TensorFlow router must return null for other protocols (e.g. the NSFW model).
const localRouter = (url: string | string[]): tf.io.IOHandler | null =>
  url === cocoPath
    ? {
        load: async () => {
          const manifest: tf.io.ModelJSON = JSON.parse(
            await readFile(join(directory, 'model.json'), 'utf8'),
          );
          const shards = await Promise.all(
            manifest.weightsManifest
              .flatMap((group) => group.paths)
              .map((file) => {
                if (!/^group1-shard[1-5]of5$/.test(file))
                  throw Error('Unexpected COCO-SSD shard');
                return readFile(join(directory, file));
              }),
          );
          return {
            modelTopology: manifest.modelTopology,
            weightSpecs: manifest.weightsManifest.flatMap(
              (group) => group.weights,
            ),
            weightData: new Uint8Array(Buffer.concat(shards)).buffer,
          };
        },
      }
    : null;
tf.io.registerLoadRouter(
  localRouter as Parameters<typeof tf.io.registerLoadRouter>[0],
);
async function initialize() {
  setThreadsCount(1);
  setWasmPaths(
    dirname(require.resolve('@tensorflow/tfjs-backend-wasm')).replaceAll(
      '\\',
      '/',
    ) + '/',
  );
  if (!(await tf.setBackend('wasm')))
    throw Error('Local inference unavailable');
  await tf.ready();
  return Promise.all([
    loadGraph('blazeface'),
    coco.load({ base: 'lite_mobilenet_v2', modelUrl: cocoPath }),
  ]);
}
let modelsReady: ReturnType<typeof initialize> | undefined;
export function containsPerson(face: number, body: number) {
  if (![face, body].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
    throw new Error('Invalid person score');
  return face > threshold || body > threshold;
}

// Only confidence scores are needed. Neither identity nor facial features are retained.
export async function inspectScene(bytes: Buffer) {
  modelsReady ??= initialize().catch((error: unknown) => {
    modelsReady = undefined;
    throw error;
  });
  const [faceModel, bodyModel] = await modelsReady;
  const small = new Uint8Array(
    await sharp(bytes, { limitInputPixels: 40000000 })
      .rotate()
      .resize(256, 256, { fit: 'contain' })
      .flatten({ background: 'white' })
      .toColourspace('srgb')
      .raw()
      .toBuffer(),
  );
  const face = tf.tidy(() => {
    const input = tf
      .tensor4d(small, [1, 256, 256, 3], 'float32')
      .div(127.5)
      .sub(1);
    const outputs = faceModel.execute(input, [
      'Identity',
      'Identity_1',
    ]) as tf.Tensor[];
    return Math.max(...outputs.map((t) => t.max().sigmoid().dataSync()[0]!));
  });
  const { data, info } = await sharp(bytes, { limitInputPixels: 40000000 })
    .rotate()
    .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: 'white' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const input = tf.tensor3d(
    new Uint8Array(data),
    [info.height, info.width, 3],
    'int32',
  );
  try {
    return sceneReport(
      face,
      await bodyModel.detect(input, 40, 0.45),
      info.width * info.height,
    );
  } finally {
    input.dispose();
  }
}

const vehicles = new Set(['car', 'truck', 'bus']);
const subjects = new Set([
  'cat',
  'dog',
  'bird',
  'horse',
  'sheep',
  'cow',
  'elephant',
  'bear',
  'zebra',
  'giraffe',
  'banana',
  'apple',
  'sandwich',
  'orange',
  'broccoli',
  'carrot',
  'hot dog',
  'pizza',
  'donut',
  'cake',
  'wine glass',
  'bottle',
  'cell phone',
  'teddy bear',
  'sports ball',
  'tennis racket',
  'skateboard',
]);
const appliances = new Set([
  'microwave',
  'oven',
  'toaster',
  'refrigerator',
  'tv',
  'laptop',
]);
const surroundings = new Set([
  'couch',
  'chair',
  'bed',
  'dining table',
  'sink',
  'toilet',
]);
export function classifyScene(
  face: number,
  objects: coco.DetectedObject[],
  area: number,
) {
  const body = Math.max(
    0,
    ...objects.filter((o) => o.class === 'person').map((o) => o.score),
  );
  if (containsPerson(face, body)) return 'person';
  const confident = objects.filter((o) => o.score >= 0.5);
  const furnished = confident.some((o) => surroundings.has(o.class));
  if (
    confident.some((o) => {
      const fraction = (o.bbox[2] * o.bbox[3]) / area;
      return (
        (subjects.has(o.class) && fraction >= 0.14) ||
        (!furnished && appliances.has(o.class) && fraction >= 0.52)
      );
    })
  )
    return 'off_topic';
  return 'safe';
}

// Keep informational detections separate from the decision. A vehicle never
// overrides a refusal and does not by itself require a human review.
export function sceneReport(
  face: number,
  objects: coco.DetectedObject[],
  area: number,
) {
  const scene = classifyScene(face, objects, area);
  if (scene !== 'safe') return { scene };
  const vehicleConfidence = Math.max(
    0,
    ...objects
      .filter((o) => vehicles.has(o.class) && o.score >= 0.5 && o.score <= 1)
      .map((o) => o.score),
  );
  return { scene, ...(vehicleConfidence && { vehicleConfidence }) };
}
