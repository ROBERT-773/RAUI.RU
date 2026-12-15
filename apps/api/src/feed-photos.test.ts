import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed } from './modules/professional/feed-parser';
import { importItem } from './modules/professional/contracts';
import { FeedPhotos } from './modules/professional/feed-photos';
import { FeedPhotoFetcher } from './modules/professional/feed-photos-fetch';
import {
  HeadObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import sharp from 'sharp';
import dns from 'node:dns/promises';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as config from './config';
import { MediaWorker } from './modules/media/worker';
import { configureMediaWorkerImages } from './modules/media/worker-runtime';
import { ConfiguredStorage } from './modules/media/storage';
import { Media, type MediaRow } from './modules/media/media';
import {
  storeImageVariants,
  storedVariantKeys,
  variantKeys,
  listingVariantKeys,
} from './modules/media/image-variants';
import {
  brandLegacyRendition,
  markOverlay,
  LegacyPhotoCache,
} from './modules/media/listing-watermark';

test('provider galleries preserve photos, plans, signed query parameters and the default photo', () => {
  const cover = 'https://cdn.example/cover.jpg?x=1&y=2',
    plan = 'https://cdn.example/plan.png';
  const escaped = cover.replace('&', '&amp;'),
    gallery = [
      { url: cover, kind: 'photo' },
      { url: plan, kind: 'floor_plan' },
    ];
  for (const xml of [
    `<realty-feed xmlns="http://webmaster.yandex.ru/schemas/feed/realty/2010-06"><offer internal-id="1"><image>${escaped}</image><image tag="floor-plan">${plan}</image></offer></realty-feed>`,
    `<Feed><Feed_Version>2</Feed_Version><Object><Photos><PhotoSchema><FullUrl>${escaped}</FullUrl><IsDefault>true</IsDefault></PhotoSchema></Photos><LayoutPhoto><FullUrl>${plan}</FullUrl><IsDefault>false</IsDefault></LayoutPhoto></Object></Feed>`,
    `<complexes><complex><images><image>${escaped}</image></images><buildings><building><flats><flat><plans><plan>${plan}</plan></plans></flat></flats></building></buildings></complex></complexes>`,
  ]) {
    const [row] = parseFeed(xml, 'xml', {}) as { photos: unknown }[];
    assert.deepEqual(importItem.shape.photos.parse(row!.photos), gallery);
  }
  const avito = `<Ads formatVersion="3" target="Avito.ru"><Ad><Images><Image url="${escaped}"/><Image url="https://cdn.example/flat.jpg"/></Images></Ad></Ads>`;
  const [row] = parseFeed(avito, 'xml', {}) as { photos: unknown }[];
  assert.deepEqual(row!.photos, [
    gallery[0],
    { url: 'https://cdn.example/flat.jpg', kind: 'photo' },
  ]);
  const cian = `<feed><feed_version>2</feed_version><object><Photos><PhotoSchema><FullUrl>https://cdn.example/second.jpg</FullUrl></PhotoSchema><PhotoSchema><FullUrl>${escaped}</FullUrl><IsDefault>true</IsDefault></PhotoSchema></Photos></object></feed>`;
  assert.partialDeepStrictEqual(parseFeed(cian, 'xml', {})[0], {
    photos: [
      gallery[0],
      { url: 'https://cdn.example/second.jpg', kind: 'photo' },
    ],
  });
});
test('photo fetches validate all resolved addresses and pin TLS to the selected address for an approved media host', async (t) => {
  const before = process.env.FEED_MEDIA_ALLOWED_HOSTS;
  process.env.FEED_MEDIA_ALLOWED_HOSTS = 'cdn.example';
  t.after(() => {
    if (before === undefined) delete process.env.FEED_MEDIA_ALLOWED_HOSTS;
    else process.env.FEED_MEDIA_ALLOWED_HOSTS = before;
  });
  const png = await sharp({
    create: { width: 3, height: 2, channels: 3, background: 'blue' },
  })
    .png()
    .toBuffer();
  let local = false,
    status = 200,
    mime = 'image/png',
    requests = 0;
  t.mock.method(dns, 'lookup', async () => [
    { address: local ? '127.0.0.1' : '8.8.8.8', family: 4 },
  ]);
  t.mock.method(https, 'request', ((
    url: URL,
    options: https.RequestOptions,
    callback: (res: unknown) => void,
  ) => {
    requests++;
    assert.equal(url.hostname, 'cdn.example');
    assert.equal(options.servername, url.hostname);
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.family, 4);
    options.lookup!(url.hostname, {}, (error, address) => {
      assert.equal(error, null);
      assert.equal(address, '8.8.8.8');
    });
    return Object.assign(new EventEmitter(), {
      end() {
        callback(
          Object.assign(Readable.from([png]), {
            statusCode: status,
            headers: { 'content-type': mime },
          }),
        );
      },
    });
  }) as never);
  const fetcher = new FeedPhotoFetcher();
  const url = 'https://cdn.example/a.png';
  assert.deepEqual(await fetcher.fetch(url), { bytes: png, mime: 'image/png' });
  await assert.rejects(fetcher.fetch('https://other.example/a.png'));
  local = true;
  await assert.rejects(fetcher.fetch(url));
  local = false;
  assert.equal(requests, 1);
  status = 302;
  await assert.rejects(fetcher.fetch(url));
  status = 200;
  mime = 'text/html';
  await assert.rejects(fetcher.fetch(url));
});
test('real derivatives are reserved before writes; partial storage failures are retryable and committed keys survive release', async (t) => {
  const bytes = await sharp({
    create: { width: 7, height: 4, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
  const objects = new Map<string, Buffer>();
  const reservations = new Map<string, { keys: string[]; due: boolean }>();
  const existing: unknown[] = [];
  const existenceChecks: string[] = [];
  const deletedKeys: string[] = [];
  const db = {
    rows: async () => existing,
    pool: {
      query: async (sql: string, args: unknown[] = []) => {
        if (sql.includes('FROM prohibited_listing_images')) return { rows: [] };
        if (sql.startsWith('INSERT INTO professional_photo_cleanup'))
          reservations.set(args[0] as string, {
            keys: args[1] as string[],
            due: false,
          });
        else if (
          sql.startsWith('UPDATE professional_photo_cleanup SET available_at')
        )
          for (const id of args[0] as string[]) {
            const r = reservations.get(id);
            if (r) r.due = true;
          }
        else if (sql.includes('WITH due AS'))
          return {
            rows: [...reservations]
              .filter(([, r]) => r.due)
              .map(([media_id, r]) => ({ media_id, object_keys: r.keys })),
          };
        else if (sql.startsWith('SELECT candidate.key FROM unnest'))
          return { rows: (args[0] as string[]).map((key) => ({ key })) };
        else if (sql.startsWith('DELETE FROM professional_photo_cleanup'))
          reservations.delete(args[0] as string);
        else throw new Error('Unexpected SQL');
        return { rows: [] };
      },
    },
  };
  let failAt: string | undefined,
    failedDelete: string | undefined,
    payload = bytes;
  const storage = {
    exists: async (key: string) => {
      existenceChecks.push(key);
      return objects.has(key);
    },
    get: async (key: string) => objects.get(key)!,
    put: async (key: string, value: Buffer) => {
      assert.ok([...reservations.values()].some((r) => r.keys.includes(key)));
      objects.set(key, value);
      if (key.endsWith(failAt ?? '!')) throw new Error('storage unavailable');
    },
    delete: async (key: string) => {
      deletedKeys.push(key);
      if (key === failedDelete) throw new Error('delete unavailable');
      objects.delete(key);
    },
  };
  const photos = new FeedPhotos(db as never, storage, {
    fetch: async () => ({ bytes: payload, mime: 'image/png' }),
  });
  const input = { url: 'https://cdn.example/a.png', kind: 'photo' as const };
  const prepared = await photos.prepare([input]);
  const { variants } = prepared[0]!;
  assert.deepEqual(Object.keys(variants).sort(), ['large', 'small', 'thumb']);
  assert.equal(objects.size, 2);
  assert.equal(variants.small!.key, variants.thumb!.key);
  assert.equal(variants.large!.key, variants.thumb!.key);
  for (const v of Object.values(variants)) {
    const meta = await sharp(objects.get(v.key)).metadata();
    assert.equal(meta.width, 7);
    assert.equal(meta.height, 4);
    assert.equal(meta.format, 'webp');
  }
  failedDelete = prepared[0]!.originalKey;
  const errorLog = t.mock.method(console, 'error', () => {});
  await photos.release(prepared);
  assert.equal(errorLog.mock.callCount(), 1);
  assert.deepEqual([...objects.keys()], [failedDelete]);
  assert.equal(reservations.size, 1);
  failedDelete = undefined;
  await photos.cleanup();
  assert.equal(objects.size, 0);
  assert.equal(reservations.size, 0);
  failAt = 'small.webp';
  await assert.rejects(photos.prepare([input]), /storage unavailable/);
  assert.equal(objects.size, 0);
  assert.equal(reservations.size, 0);
  failAt = undefined;
  payload = bytes.subarray(0, 64);
  assert.equal((await sharp(payload).metadata()).width, 7);
  await assert.rejects(photos.prepare([input]), /пиксели/);
  assert.equal(objects.size, 0);
  assert.equal(reservations.size, 0);
  payload = Buffer.from('not an image');
  await assert.rejects(photos.prepare([input]), /image/i);
  assert.equal(objects.size, 0);
  assert.equal(reservations.size, 0);
  payload = bytes;
  await assert.rejects(photos.prepare([input, input]), /повторяется/);
  assert.equal(objects.size, 0);
  const committed = await photos.prepare([input]);
  const media = committed[0]!;
  const writes: unknown[][] = [];
  const transaction = {
    query: async (statement: string, args: unknown[]) => {
      if (statement.startsWith('SELECT seller_id'))
        return { rows: [{ seller_id: 'seller' }], rowCount: 1 };
      if (statement.startsWith('SELECT id,kind')) return { rows: [] };
      if (statement.startsWith('SELECT count')) return { rows: [{ count: 0 }] };
      if (statement.startsWith('DELETE FROM professional_photo_cleanup'))
        return { rowCount: Number(reservations.delete(args[0] as string)) };
      if (statement.startsWith('INSERT INTO media')) {
        writes.push(args);
        return { rowCount: 1 };
      }
      throw new Error('Unexpected transition: ' + statement);
    },
  };
  assert.equal(
    await photos.replace(transaction as never, 'listing', committed),
    true,
  );
  assert.equal(writes[0]![0], media.id);
  assert.equal(reservations.size, 0);
  await photos.release(committed);
  assert.equal(objects.size, 2);
  assert.deepEqual(objects.get(media.originalKey), bytes);

  existing.push({
    id: media.id,
    kind: media.kind,
    content_sha256: media.sha256,
    feed_photo_position: 0,
    manual_photo_position: null,
    mime: media.mime,
    state: 'ready',
    original_key: media.originalKey,
    variants: media.variants,
  });
  const source = {
    feedId: 'feed',
    externalReference: 'a',
    foldReference: false,
  };
  const replayed = await photos.prepare([input], undefined, source);
  assert.deepEqual(replayed, [{ ...media, reused: true }]);
  assert.deepEqual(existenceChecks, [
    media.originalKey,
    media.variants.thumb!.key,
  ]);
  assert.equal(objects.size, 2);
  assert.equal(reservations.size, 0);

  // The SQL deletion trigger queues the key from every logical variant.
  reservations.set(media.id, {
    keys: [
      media.originalKey,
      ...Object.values(media.variants).map((v) => v.key),
    ],
    due: true,
  });
  deletedKeys.length = 0;
  await photos.cleanup();
  assert.deepEqual(deletedKeys, existenceChecks);
  assert.equal(objects.size, 0);
  assert.equal(reservations.size, 0);
});

test('S3 checks existence using metadata; only missing or empty objects need replacing', async (t) => {
  const settings = config.envSchema.parse({
    DATABASE_URL: 'postgresql://localhost/test',
    REDIS_URL: 'redis://localhost',
    WEB_ORIGIN: 'http://localhost:3000',
    STORAGE_DRIVER: 's3',
    S3_BUCKET: 'fixture',
  });
  t.mock.method(config, 'loadConfig', () => settings);
  let status = 200,
    length = 12;
  t.mock.method(
    S3Client.prototype,
    'send',
    async (command: HeadObjectCommand) => {
      assert.ok(command instanceof HeadObjectCommand);
      assert.deepEqual(command.input, {
        Bucket: 'fixture',
        Key: 'originals/image.png',
      });
      if (status !== 200)
        throw new S3ServiceException({
          name: 'TestStatus',
          message: 'S3 ' + status,
          $fault: 'client',
          $metadata: { httpStatusCode: status },
        });
      return { ContentLength: length };
    },
  );
  const storage = new ConfiguredStorage(),
    key = 'originals/image.png';
  assert.equal(await storage.exists(key), true);
  length = 0;
  assert.equal(await storage.exists(key), false);
  status = 404;
  assert.equal(await storage.exists(key), false);
  status = 403;
  await assert.rejects(storage.exists(key), /S3 403/);
});

test('the upload worker stores one readable rendition for a small photo and keeps the thumbnail URL', async (t) => {
  const { memory, files, items } = sharp.cache();
  const threads = sharp.concurrency();
  t.after(() => {
    sharp.cache({ memory: memory.max, files: files.max, items: items.max });
    sharp.concurrency(threads);
  });
  configureMediaWorkerImages();
  assert.equal(sharp.concurrency(), 1);
  for (const limit of Object.values(sharp.cache())) assert.equal(limit.max, 0);

  const directory = await mkdtemp(join(tmpdir(), 'raui-media-worker-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = config.envSchema.parse({
    DATABASE_URL: 'postgresql://localhost/test',
    REDIS_URL: 'redis://localhost',
    WEB_ORIGIN: 'http://localhost:3000',
    LOCAL_PRIVATE_DIR: directory,
  });
  t.mock.method(config, 'loadConfig', () => settings);
  const storage = new ConfiguredStorage();
  const id = randomUUID();
  const originalKey = 'originals/' + id + '.png';
  const data = await sharp({
    create: { width: 249, height: 83, channels: 3, background: 'navy' },
  })
    .png()
    .toBuffer();
  await storage.put(originalKey, data, 'image/png');
  const writes: { statement: string; args: unknown[] }[] = [];
  let canRenew = true;
  const transaction = {
    query: async (statement: string, args: unknown[]) => {
      writes.push({ statement, args });
      if (!canRenew && statement.includes('UPDATE media_jobs SET lease_until'))
        return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
  };
  const db = {
    pool: transaction,
    transaction: async (work: (sql: typeof transaction) => Promise<unknown>) =>
      work(transaction),
    rows: async (sql: string) =>
      sql.includes('FROM media_jobs')
        ? [{ id: 'job', media_id: id, attempts: 0 }]
        : [{ id, kind: 'photo', original_key: originalKey }],
  };
  const events: string[] = [];
  const audit = {
    record: async (_sql: unknown, _actor: unknown, event: string) => {
      events.push(event);
    },
  };
  const worker = new MediaWorker(db as never, storage, audit as never);
  assert.equal(await worker.once(), true);
  assert.deepEqual(events, ['media.processed']);
  const heartbeat = writes.find((w) =>
    w.statement.includes('UPDATE media_jobs SET lease_until'),
  );
  assert.ok(heartbeat);
  assert.ok(heartbeat.statement.includes('l.deleted_at IS NULL'));
  assert.match(heartbeat.statement, /interval '1 minute'/);
  assert.ok(
    writes.some(({ statement }) =>
      statement.includes(
        "attempts=attempts+1,lease_until=clock_timestamp()+interval '1 minute'",
      ),
    ),
  );
  assert.deepEqual(heartbeat.args, ['job', 1]);
  const done = writes.find((w) => w.statement.includes("SET state='done'"));
  assert.deepEqual(done?.args, ['job', 1]);
  const result = writes.find((w) => w.statement.includes("SET state='ready'"))!;
  assert.equal(result.args[0], id);
  assert.equal(result.args[2], createHash('sha256').update(data).digest('hex'));
  const variants: MediaRow['variants'] = JSON.parse(result.args[1] as string);
  assert.deepEqual(Object.keys(variants).sort(), ['large', 'small', 'thumb']);
  assert.equal(variants.small!.key, variants.large!.key);
  assert.deepEqual(variants.small, variants.thumb);
  for (const variant of Object.values(variants)) {
    const info = await sharp(await storage.get(variant.key)).metadata();
    assert.equal(info.format, 'webp');
    assert.equal(info.width, 249);
    assert.equal(info.height, 83);
  }
  assert.deepEqual(await storage.get(originalKey), data);

  canRenew = false;
  events.length = 0;
  const put = t.mock.method(storage, 'put');
  assert.equal(await worker.once(), true);
  assert.equal(put.mock.callCount(), 0);
  assert.deepEqual(events, ['media.retry']);
});

test('new uploads store at most two display files, maintain original quality settings and preserve old cleanup keys', async () => {
  const id = randomUUID();
  const input = await sharp({
    create: { width: 1920, height: 1080, channels: 3, background: '#59759d' },
  })
    .jpeg()
    .toBuffer();
  const storage = new Map<string, Buffer>();
  const variants = await storeImageVariants(
    {
      async put(key: string, bytes: Buffer) {
        assert.equal(storage.has(key), false);
        storage.set(key, bytes);
      },
    } as never,
    id,
    input,
    'photo',
  );
  assert.equal(storage.size, 2);
  assert.deepEqual(variants.thumb, variants.small);
  assert.equal(variants.avif, undefined);
  assert.deepEqual(storedVariantKeys(id, 'photo', variants), [
    ...storage.keys(),
  ]);
  assert.deepEqual(listingVariantKeys(id, variants), [...storage.keys()]);
  assert.equal(
    storedVariantKeys(id, 'photo', {
      ...variants,
      thumb: { ...variants.thumb!, width: 1 },
    }),
    undefined,
  );
  for (const [name, width] of [
    ['small', 800],
    ['large', 1600],
  ] as const) {
    const height = (width * 9) / 16;
    const originalPipeline = await sharp(input)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .composite([markOverlay(width, height)])
      .webp({ quality: 80 })
      .toBuffer();
    assert.deepEqual(storage.get(variants[name]!.key), originalPipeline);
  }
  const keys = variantKeys(id, true);
  const legacy = {
    thumb: { key: keys[0]!, width: 240, height: 135, mime: 'image/webp' },
    small: variants.small!,
    large: variants.large!,
    avif: { key: keys[3]!, width: 1600, height: 900, mime: 'image/avif' },
  };
  assert.deepEqual(storedVariantKeys(id, 'photo', legacy), keys);
  assert.deepEqual(listingVariantKeys(id, legacy), keys);
  assert.equal(storedVariantKeys(randomUUID(), 'photo', legacy), undefined);
  assert.equal(
    storedVariantKeys(id, 'photo', {
      ...legacy,
      small: { ...legacy.small, key: 'wrong' },
    }),
    undefined,
  );
});

test('listing derivatives have a single lower-right raui.ru mark after orientation at every published size', async () => {
  const original = await sharp({
    create: { width: 1100, height: 450, channels: 3, background: '#9e9e9e' },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const hash = () => createHash('sha256').update(original).digest('hex');
  const originalHash = hash();
  const objects = new Map<string, Buffer>();
  const storage = {
    put: async (k: string, b: Buffer) => {
      objects.set(k, b);
    },
  };
  const id = randomUUID();
  const photos = await storeImageVariants(
    storage as never,
    id,
    original,
    'photo',
  );
  const plans = await storeImageVariants(
    storage as never,
    id,
    original,
    'floor_plan',
  );
  const once = new Map(objects);
  await storeImageVariants(storage as never, id, original, 'photo');
  assert.equal(hash(), originalHash);
  for (const name of ['thumb', 'small', 'large']) {
    const photo = photos[name]!,
      plan = plans[name]!;
    assert.equal(photo.width, 450);
    assert.ok(photo.height > photo.width);
    assert.ok(photo.key.includes('/raui-v1/'));
    assert.ok(!plan.key.includes('/raui-v1/'));
    const encoded = objects.get(photo.key)!;
    assert.deepEqual(encoded, once.get(photo.key));
    const processed = await sharp(encoded)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const plain = await sharp(objects.get(plan.key)!)
      .removeAlpha()
      .raw()
      .toBuffer();
    let letter = 0,
      outline = 0,
      outside = 0;
    for (let y = 0; y < photo.height; y++)
      for (let x = 0; x < photo.width; x++) {
        const pos = (y * photo.width + x) * processed.info.channels;
        const delta = processed.data[pos]! - plain[pos]!;
        if (x < photo.width * 0.57 || y < photo.height * 0.7)
          outside = Math.max(outside, Math.abs(delta));
        else {
          if (delta > 28) letter++;
          if (delta < -28) outline++;
        }
      }
    assert.ok(
      letter > 7 && outline > 25,
      'readable bright strokes and a thin dark outline: ' + name,
    );
    assert.ok(outside < 8, 'pixels far from watermark stay the same: ' + name);
  }
});

test('older public photos are stamped on delivery; plans, already marked bytes and access checks are preserved', async () => {
  const raw = await sharp({
    create: { width: 240, height: 145, channels: 3, background: 'white' },
  })
    .webp()
    .toBuffer();
  const id = randomUUID();
  let visible = true;
  const row = {
    id,
    listing_id: randomUUID(),
    state: 'ready',
    kind: 'photo',
    variants: {
      small: { key: 'processed/' + id + '/small.webp', mime: 'image/webp' },
    },
  };
  let stored = raw,
    reads = 0;
  const access = { visible: async () => visible };
  const media = new Media(
    { rows: async () => [row] } as never,
    access as never,
    {
      get: async () => {
        reads++;
        return stored;
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  let last: Buffer | undefined;
  const response = {
    setHeader() {},
    send: (b: Buffer) => {
      last = b;
    },
  };
  const get = () => media.content(undefined, id, 'small', response as never);
  await Promise.all([get(), get()]);
  assert.equal(reads, 1);
  assert.deepEqual(last, await brandLegacyRendition(raw, 'image/webp'));
  assert.notDeepEqual(last, raw);
  visible = false;
  await assert.rejects(get());
  assert.equal(reads, 1);
  visible = true;
  row.kind = 'floor_plan';
  await get();
  assert.deepEqual(last, raw);
  row.kind = 'photo';
  row.variants.small.key = 'processed/' + id + '/raui-v1/small.webp';
  stored = await brandLegacyRendition(raw, 'image/webp');
  await get();
  assert.deepEqual(last, stored);
});

test('legacy rendering recovers after errors and a one-pixel thumbnail is handled', async () => {
  const cache = new LegacyPhotoCache();
  await assert.rejects(
    cache.get('a', async () => {
      throw Error('invalid');
    }),
  );
  const one = await sharp({
    create: { width: 1, height: 1, channels: 3, background: 'white' },
  })
    .webp()
    .toBuffer();
  const marked = await cache.get('a', () =>
    brandLegacyRendition(one, 'image/webp'),
  );
  assert.equal((await sharp(marked).metadata()).width, 1);
});

test('the wordmark has transparent space and translucent strokes on both bright and dark photos', async () => {
  const layer = markOverlay(800, 600).input;
  assert.ok(Buffer.isBuffer(layer));
  const rgba = await sharp(layer).ensureAlpha().raw().toBuffer();
  const alpha = rgba.filter((_, i) => i % 4 === 3);
  assert.ok(Math.max(...alpha) <= 196);
  assert.ok(alpha.filter((value) => value === 0).length > alpha.length * 0.5);
  for (const shade of [235, 28]) {
    const input = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: shade, g: shade, b: shade },
      },
    })
      .png()
      .toBuffer();
    const bytes = await brandLegacyRendition(input, 'image/png');
    assert.equal((await sharp(bytes).metadata()).format, 'png');
    const crop = await sharp(bytes)
      .extract({ left: 650, top: 530, width: 150, height: 70 })
      .removeAlpha()
      .raw()
      .toBuffer();
    const changed = crop.filter(
      (v, i) => i % 3 === 0 && (shade > 100 ? shade - v > 35 : v - shade > 35),
    ).length;
    assert.ok(
      changed > 35,
      'visible outlines on light, and visible letters on dark.',
    );
  }
});
