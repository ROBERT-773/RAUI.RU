import { parentPort } from 'node:worker_threads';
import { inspectScene } from './people';
import { checkNsfw } from './nsfw';

parentPort?.on('message', async (image: Uint8Array) => {
  try {
    const bytes = Buffer.from(image.buffer, image.byteOffset, image.byteLength);
    const scene = await inspectScene(bytes);
    const explicit = await checkNsfw(bytes);
    parentPort!.postMessage(explicit ? 'explicit_image' : scene);
  } catch {
    parentPort!.postMessage('error');
  }
});
