import { retryAfterMs } from './retry-after';

const parallelReads = 4;
const retries = 2;
const maximumAutomaticWait = 8000;
let readsInFlight = 0;
let resumeAt = 0;
const queue: (() => void)[] = [];

const readOnlyPosts = new Set([
  'v1/auth/phone-sign-in/delivery',
  'v1/search',
  'v1/search/map',
  'v1/search/selection',
]);

export function isReadOnlyPost(path: string, method: string) {
  return method.toUpperCase() === 'POST' && readOnlyPosts.has(path);
}

async function withReadSlot(operation: () => Promise<Response>) {
  if (readsInFlight < parallelReads) readsInFlight++;
  else await new Promise<void>((resolve) => queue.push(resolve));
  try {
    return await operation();
  } finally {
    const next = queue.shift();
    if (next) next();
    else readsInFlight--;
  }
}

export function fetchApiRead(input: string, options: RequestInit) {
  return withReadSlot(async () => {
    const deadline = Date.now() + maximumAutomaticWait;
    for (let attempt = 0; ; attempt++) {
      while (resumeAt > Date.now()) {
        if (resumeAt > deadline)
          return new Response(null, {
            status: 429,
            headers: {
              'Retry-After': String(Math.ceil((resumeAt - Date.now()) / 1000)),
            },
          });
        await new Promise((resolve) =>
          setTimeout(resolve, resumeAt - Date.now()),
        );
      }

      const response = await fetch(input, options);
      if (response.status !== 429) return response;

      const delay = Math.max(
        retryAfterMs(response.headers.get('Retry-After')) ?? 0,
        400 * 2 ** attempt + Math.floor(Math.random() * 150),
      );
      resumeAt = Math.max(resumeAt, Date.now() + delay);
      if (attempt === retries || resumeAt > deadline) return response;
      void response.body?.cancel().catch(() => undefined);
    }
  });
}
