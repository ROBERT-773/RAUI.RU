import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import test, { type TestContext } from 'node:test';
import sharp from 'sharp';
import type { Database } from '../database/database';
import type { Audit } from '../audit/audit';
import { isStampedKey } from './listing-watermark';
import { PhotoSceneClassifier, photoSceneSettings } from './photo-scene';
import type { ObjectStorage } from './storage';
import { MediaWorker } from './worker';

async function fixturePhoto() {
  return sharp({
    create: { width: 720, height: 80, channels: 3, background: 'navy' },
  })
    .png()
    .toBuffer();
}

async function localModel(
  t: TestContext,
  reply: (result: ServerResponse) => void,
) {
  const requests: {
    method: string | undefined;
    url: string | undefined;
    body: string;
  }[] = [];
  const server = createServer((request, result) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (value: string) => {
      body += value;
    });
    request.on('end', () => {
      requests.push({ method: request.method, url: request.url, body });
      reply(result);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return {
    requests,
    env: {
      PHOTO_SCENE_ENABLED: 'true',
      PHOTO_SCENE_OLLAMA_ORIGIN: 'http://127.0.0.1:' + address.port,
      PHOTO_SCENE_TIMEOUT_MS: '500',
    },
  };
}

function answer(result: ServerResponse, scene: string, confidence: number) {
  result.end(
    JSON.stringify({
      message: { content: JSON.stringify({ scene, confidence }) },
    }),
  );
}

test('only an explicitly enabled private IP or loopback can receive photos', () => {
  assert.equal(photoSceneSettings({}), undefined);
  const enabled = { PHOTO_SCENE_ENABLED: 'true' };
  for (const origin of [
    'https://ollama.com',
    'http://10.example.com:11434',
    'http://172.32.0.1:11434',
    'http://169.254.169.254',
    'http://user:pass@127.0.0.1:11434',
    'http://127.0.0.1:11434/open-proxy',
    'http://127.0.0.1:11434/?redirect=external',
  ]) {
    assert.equal(
      photoSceneSettings({ ...enabled, PHOTO_SCENE_OLLAMA_ORIGIN: origin }),
      undefined,
    );
  }
  assert.equal(
    photoSceneSettings({
      ...enabled,
      PHOTO_SCENE_OLLAMA_ORIGIN: 'http://localhost:11434',
    })?.endpoint.href,
    'http://127.0.0.1:11434/api/chat',
  );
  assert(
    photoSceneSettings({
      ...enabled,
      PHOTO_SCENE_OLLAMA_ORIGIN: 'http://172.16.0.20:11434',
    }),
  );
});

test('calls the local Ollama vision contract with bounded pixels and rejects uncertain labels', async (t) => {
  const answers: [string, number][] = [
    ['balcony', 0.96],
    ['floor_plan', 0.89],
    ['floor_plan', 0.95],
  ];
  const fixture = await localModel(t, (result) =>
    answer(result, ...answers.shift()!),
  );
  const model = new PhotoSceneClassifier(photoSceneSettings(fixture.env));
  const bytes = await fixturePhoto();
  assert.equal(await model.classify(bytes), 'balcony');
  assert.equal(await model.classify(bytes), null);
  assert.equal(await model.classify(bytes), 'floor_plan');
  const first = fixture.requests[0]!;
  assert.equal(first.url, '/api/chat');
  assert.equal(first.method, 'POST');
  const request = JSON.parse(first.body) as {
    model: string;
    stream: boolean;
    format: { properties: { scene: { enum: string[] } } };
    messages: { images: string[] }[];
  };
  assert.equal(request.model, 'qwen2.5vl:3b');
  assert.equal(request.stream, false);
  assert(request.format.properties.scene.enum.includes('surroundings'));
  const image = await sharp(
    Buffer.from(request.messages[0]!.images[0]!, 'base64'),
  ).metadata();
  assert.equal(image.format, 'jpeg');
  assert.equal(image.width, 640);
  assert(image.height <= 640);
  assert.equal(image.exif, undefined);
});

test('bad responses, redirects and outages keep ordinary photos unlabelled', async (t) => {
  for (const mode of ['redirect', 'malformed', 'large', 'outage', 'timeout']) {
    await t.test(mode, async (subtest) => {
      const fixture = await localModel(subtest, (result) => {
        if (mode === 'timeout') return;
        if (mode === 'redirect') {
          result.writeHead(302, { Location: '/unexpected' });
          result.end();
        } else if (mode === 'malformed') {
          answer(result, 'unknown', 1);
        } else if (mode === 'large') {
          result.end('X'.repeat(12_000));
        } else {
          result.writeHead(503).end();
        }
      });
      const model = new PhotoSceneClassifier(photoSceneSettings(fixture.env));
      const bytes = await fixturePhoto();
      assert.equal(await model.classify(bytes), null);
      assert.equal(await model.classify(bytes), null);
      assert.deepEqual(
        fixture.requests.map(({ url }) => url),
        ['/api/chat'],
      );
    });
  }
});

test('the media worker stores a detected plan without branding and falls back when a plan slot is unavailable', async (t) => {
  for (const full of [false, true]) {
    await t.test(full ? 'no slot' : 'floor plan', async (subtest) => {
      const model = await localModel(subtest, (result) =>
        answer(result, 'floor_plan', 0.99),
      );
      const image = await fixturePhoto();
      const id = '33333333-3333-4333-8333-333333333333';
      const listingId = '11111111-1111-4111-8111-111111111111';
      const editId = '22222222-2222-4222-8222-222222222222';
      const events: string[] = [];
      const writes: unknown[][] = [];
      const storage: ObjectStorage = {
        get: async () => image,
        put: async (key: string) => {
          events.push(key);
        },
        exists: async () => false,
        delete: async () => undefined,
      };
      const sql = {
        query: async (query: string, args: unknown[]) => {
          if (query.includes("SET kind='floor_plan'")) events.push('reserve');
          if (query.includes("SET state='ready'")) {
            writes.push(args);
            events.push('ready');
          }
          return { rowCount: 1, rows: [] };
        },
      };
      const db = {
        pool: sql,
        transaction: (work: (sql: unknown) => unknown) => work(sql),
        rows: async (query: string, args: unknown[]) => {
          if (query.includes('SELECT j.* FROM media_jobs'))
            return [{ id: 'job', media_id: id, attempts: 0 }];
          if (query.startsWith('SELECT * FROM media'))
            return [
              {
                id,
                kind: 'photo',
                feed_photo_position: null,
                listing_id: null,
                active_edit_id: editId,
                original_key: 'originals/fixture.png',
              },
            ];
          if (query.includes('SELECT l.id FROM listings'))
            return [{ id: listingId }];
          if (query.startsWith('SELECT fields FROM listing_active_edits'))
            return [
              {
                fields: {
                  media: {
                    photoIds: ['existing-photo'],
                    floorPlanIds: ['existing-plan'],
                  },
                },
              },
            ];
          if (query.includes('coalesce(bool_or(')) {
            assert.deepEqual(args, [
              listingId,
              editId,
              id,
              ['existing-plan'],
              ['existing-photo'],
            ]);
            return [{ count: full ? '100' : '4', duplicate: false }];
          }
          throw new Error('Unexpected database query');
        },
      } as unknown as Database;
      const audit = { record: async () => undefined } as unknown as Audit;
      const saved = new Map(
        Object.keys(model.env).map((key) => [key, process.env[key]]),
      );
      let worker: MediaWorker;
      try {
        Object.assign(process.env, model.env);
        worker = new MediaWorker(db, storage, audit);
      } finally {
        for (const [key, value] of saved) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
      assert.equal(await worker.once(), true);
      assert.equal(model.requests.length, 1);
      assert.equal(events.at(-1), 'ready');
      assert.equal(writes.length, 1);
      assert.equal(writes[0]![3], null);
      if (full) {
        assert(!events.includes('reserve'));
        assert(events.some((key) => isStampedKey(id, key)));
      } else {
        assert.equal(events[0], 'reserve');
        assert(!events.some((key) => isStampedKey(id, key)));
      }
    });
  }
});
