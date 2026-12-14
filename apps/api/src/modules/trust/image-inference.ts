import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

type Verdict = 'explicit_image' | 'person' | 'vehicle' | 'off_topic' | null;
type Task = {
  bytes: Buffer;
  resolve: (verdict: Verdict) => void;
  reject: (reason: Error) => void;
};
let worker: Worker | undefined;
const queue: Task[] = [];
const cache = new Map<string, Verdict>();
const pending = new Map<string, Promise<Verdict>>();
let busy = false;

function processNext() {
  if (busy) return;
  const task = queue.shift();
  if (!task) return;
  try {
    const current = (worker ??= new Worker(join(__dirname, 'image-worker.js')));
    busy = true;
    current.ref();
    const timeout = setTimeout(() => finish('error'), 30000);
    function finish(result: unknown) {
      clearTimeout(timeout);
      current.off('message', finish);
      current.off('error', finish);
      current.off('exit', finish);
      if (
        result === 'safe' ||
        result === 'explicit_image' ||
        result === 'person' ||
        result === 'vehicle' ||
        result === 'off_topic'
      ) {
        current.unref();
        task!.resolve(result === 'safe' ? null : result);
      } else {
        worker = undefined;
        void current.terminate();
        task!.reject(Error('Image review unavailable'));
      }
      busy = false;
      processNext();
    }
    current.once('message', finish);
    current.once('error', finish);
    current.once('exit', finish);
    current.postMessage(task.bytes);
  } catch (error) {
    busy = false;
    task.reject(
      error instanceof Error ? error : new Error('Image review failed'),
    );
    processNext();
  }
}

export function inferImage(bytes: Buffer): Promise<Verdict> {
  const id = createHash('sha256').update(bytes).digest('hex');
  if (cache.has(id)) return Promise.resolve(cache.get(id)!);
  const existing = pending.get(id);
  if (existing) return existing;
  if (pending.size >= 12) return Promise.reject(Error('Image review busy'));
  const evaluation = new Promise<Verdict>((resolve, reject) => {
    queue.push({ bytes, resolve, reject });
    processNext();
  })
    .then((verdict) => {
      if (cache.size >= 256) cache.delete(cache.keys().next().value!);
      cache.set(id, verdict);
      return verdict;
    })
    .finally(() => pending.delete(id));
  pending.set(id, evaluation);
  return evaluation;
}
