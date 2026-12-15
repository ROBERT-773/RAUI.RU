import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import sharp from 'sharp';
import type { Actor } from '../../common/security';
import type { Sql } from '../database/database';
import {
  activeEditMediaSchema,
  applyActiveEditMedia,
  validateActiveEditMedia,
} from '../listings/active-edit-media';
import {
  retireActiveEditMedia,
  retireListingMedia,
} from './active-edit-storage';
import { Media } from './media';

const listingId = '11111111-1111-4111-8111-111111111111';
const editId = '22222222-2222-4222-8222-222222222222';
const mediaId = '33333333-3333-4333-8333-333333333333';
const seller: Actor = {
  id: '44444444-4444-4444-8444-444444444444',
  role: 'owner',
  session_id: listingId,
  email_verified_at: 'now',
  phone_verified_at: 'now',
};

function fixture(
  stagedCount = 0,
  existing?: { id: string; state: string; kind: 'photo' | 'floor_plan' },
  fault?: 'put' | 'expired' | 'replay',
) {
  const writes: string[] = [];
  const operations: string[] = [];
  const reservations = new Map<string, string[]>();
  const releases: string[] = [];
  let consumed: string | undefined;
  const headers = new Map<string, string>();
  const response = {
    setHeader: (name: string, value: string) => headers.set(name, value),
    send: (bytes: Buffer) => assert.equal(bytes.toString(), 'rendition'),
  } as unknown as Response;
  const revision = {
    listing_id: listingId,
    actor_id: seller.id,
    state: 'draft',
  };
  const picture = {
    id: mediaId,
    listing_id: null,
    active_edit_id: editId,
    kind: 'floor_plan',
    state: 'ready',
    variants: {
      small: {
        key: `processed/${mediaId}/small.webp`,
        width: 16,
        height: 16,
        mime: 'image/webp',
      },
    },
  };
  const sql = {
    query: async (query: string, args: string[]) => {
      if (query.includes('FROM users')) return { rows: [{ id: seller.id }] };
      if (query.includes('FROM prohibited_listing_images')) return { rows: [] };
      if (query.startsWith('DELETE FROM professional_photo_cleanup')) {
        assert.match(query, /NOT cleaning/);
        assert.match(query, /available_at>clock_timestamp/);
        assert.match(query, /\$3=ANY\(object_keys\)/);
        const [id, deadline, key] = args;
        assert.equal(deadline, 'lease');
        assert.ok(reservations.get(id!)?.includes(key!));
        if (fault === 'expired') return { rowCount: 0 };
        consumed = id;
        return { rowCount: 1 };
      }
      return operations.push(query);
    },
  } as unknown as Sql;
  const service = new Media(
    {
      pool: {
        async query(query: string, args: [string, string[]]) {
          const [id, keys] = args;
          if (query.startsWith('INSERT INTO professional_photo_cleanup')) {
            reservations.set(id, keys);
            return { rows: [{ deadline: 'lease' }] };
          }
          assert.match(query, /^DELETE FROM professional_photo_cleanup/);
          releases.push(id);
          reservations.delete(id);
          return { rowCount: 1 };
        },
      },
      transaction: async (run: (transaction: Sql) => unknown) => run(sql),
      rows: async (query: string, values: unknown[]) => {
        if (query.includes('FROM listing_active_edits')) return [revision];
        if (query.includes('content_sha256=$3'))
          return existing ? [existing] : [];
        if (query.includes('count(*)')) return [{ count: String(stagedCount) }];
        if (query.startsWith('INSERT INTO media')) {
          assert.match(query, /active_edit_id/);
          assert.equal(values[1], editId);
          operations.push(query);
          return [{ id: values[0], state: 'queued', kind: values[3] }];
        }
        return query.startsWith('SELECT m.id,m.kind,m.state,m.rotation,')
          ? [
              {
                id: picture.id,
                kind: picture.kind,
                state: picture.state,
                rotation: 0,
                variants: picture.variants,
                created_at: new Date(0),
              },
            ]
          : [picture];
      },
    } as never,
    {
      get: async () => ({ id: listingId, status: 'published' }),
      visible: async () =>
        assert.fail(
          'A private stage must never consult public listing visibility',
        ),
    } as never,
    {
      put: async (key: string) => {
        assert.ok(consumed && reservations.get(consumed)?.includes(key));
        writes.push(key);
        if (fault === 'put') throw new Error('lost storage response');
      },
      get: async () => Buffer.from('rendition'),
    } as never,
    {} as never,
    { record: async () => {} } as never,
    {
      run: async (
        _actor: unknown,
        _scope: unknown,
        _key: unknown,
        _body: unknown,
        work: (sql: Sql) => unknown,
        authorize: (sql: Sql) => unknown,
      ) => {
        await authorize(sql);
        if (fault === 'replay')
          return { id: mediaId, state: 'queued', kind: 'floor_plan' };
        const result = await work(sql);
        if (consumed) reservations.delete(consumed);
        return result;
      },
    } as never,
  );
  return {
    service,
    response,
    headers,
    writes,
    operations,
    revision,
    reservations,
    releases,
  };
}

test('a staged image UUID alone is invisible through the public media endpoint', async () => {
  const { service, response } = fixture();
  await assert.rejects(
    service.content(undefined, mediaId, 'small', response),
    NotFoundException,
  );
  await assert.rejects(
    service.content(seller, mediaId, 'small', response),
    NotFoundException,
  );
});

test('a staged floor plan uploads without mutating the published listing', async () => {
  const { service, writes, operations, reservations, releases } = fixture();
  const png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: '#155642' },
  })
    .png()
    .toBuffer();
  const result = await service.uploadActiveEdit(
    seller,
    editId,
    {
      kind: 'floor_plan',
      filename: 'plan.png',
      mime: 'image/png',
      base64: png.toString('base64'),
    },
    'stage-upload',
  );
  assert.equal(result.state, 'queued');
  assert.deepEqual(writes, [`originals/${result.id}.png`]);
  assert.equal(reservations.size, 0);
  assert.deepEqual(releases, []);
  assert.ok(
    operations.some((operation) =>
      operation.includes('INSERT INTO media_jobs'),
    ),
  );
  assert.ok(
    operations.every((operation) => !operation.includes('UPDATE listings ')),
  );
});

test('a lost storage response leaves the original queued; a replay or expired reservation never writes', async () => {
  const png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: '#155642' },
  })
    .png()
    .toBuffer();
  const upload = (f: ReturnType<typeof fixture>) =>
    f.service.uploadActiveEdit(
      seller,
      editId,
      {
        kind: 'floor_plan',
        filename: 'plan.png',
        mime: 'image/png',
        base64: png.toString('base64'),
      },
      'stage-upload',
    );
  const failed = fixture(0, undefined, 'put');
  await assert.rejects(upload(failed), /lost storage response/);
  assert.equal(failed.writes.length, 1);
  assert.deepEqual([...failed.reservations.values()], [failed.writes]);
  assert.deepEqual(failed.releases, []);
  const replay = fixture(0, undefined, 'replay');
  assert.equal((await upload(replay)).id, mediaId);
  assert.deepEqual(replay.writes, []);
  assert.equal(replay.reservations.size, 0);
  const expired = fixture(0, undefined, 'expired');
  await assert.rejects(upload(expired), ConflictException);
  assert.deepEqual(expired.writes, []);
});

test('a private edit lists variant metadata without returning its storage key', async () => {
  const { service } = fixture();
  const [file] = await service.listActiveEdit(seller, editId);
  assert.deepEqual(file?.variants, {
    small: { width: 16, height: 16, mime: 'image/webp' },
  });
});

test('staged floor plans are capped before writing a file to storage', async () => {
  const { service, writes, reservations } = fixture(100);
  const png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: '#155642' },
  })
    .png()
    .toBuffer();
  await assert.rejects(
    service.uploadActiveEdit(
      seller,
      editId,
      {
        kind: 'floor_plan',
        filename: 'plan.png',
        mime: 'image/png',
        base64: png.toString('base64'),
      },
      'stage-upload',
    ),
    ConflictException,
  );
  assert.deepEqual(writes, []);
  assert.equal(reservations.size, 0);
});

test('retrying a photo upload returns the ready staged plan and writes no duplicate', async () => {
  const plan = { id: mediaId, state: 'ready', kind: 'floor_plan' as const };
  const { service, writes, reservations } = fixture(0, plan);
  const png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: '#456b56' },
  })
    .png()
    .toBuffer();
  assert.deepEqual(
    await service.uploadActiveEdit(
      seller,
      editId,
      {
        kind: 'photo',
        filename: 'layout.png',
        mime: 'image/png',
        base64: png.toString('base64'),
      },
      'repeat-plan',
    ),
    plan,
  );
  assert.deepEqual(writes, []);
  assert.equal(reservations.size, 0);
});

test('private edit preview checks ownership and terminates access when the edit is cancelled', async () => {
  const { service, response, headers, revision } = fixture();
  await assert.rejects(
    service.activeEditContent(
      { ...seller, id: listingId },
      editId,
      mediaId,
      'small',
      response,
    ),
    NotFoundException,
  );
  await service.activeEditContent(seller, editId, mediaId, 'small', response);
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
  revision.state = 'cancelled';
  await assert.rejects(
    service.activeEditContent(seller, editId, mediaId, 'small', response),
    NotFoundException,
  );
});

test('staged upload validates the file before writing to storage', async () => {
  const { service, writes } = fixture();
  await assert.rejects(
    service.uploadActiveEdit(
      seller,
      editId,
      {
        filename: 'invalid.png',
        mime: 'image/png',
        base64: Buffer.from('invalid').toString('base64'),
      },
      'stage-upload',
    ),
    BadRequestException,
  );
  assert.deepEqual(writes, []);
});

test('removing a stage releases only a private slot, including repeated removal', async () => {
  const { service, operations } = fixture();
  assert.deepEqual(
    await service.discardActiveEditMedia(seller, editId, mediaId),
    { ok: true },
  );
  assert.deepEqual(
    await service.discardActiveEditMedia(seller, editId, mediaId),
    { ok: true },
  );
  assert.equal(operations.length, 2);
  for (const statement of operations) {
    assert.match(statement, /UPDATE media SET active_edit_discarded_at/);
    assert.match(
      statement,
      /active_edit_id=\$1 AND id=\$2 AND active_edit_discarded_at IS NULL/,
    );
  }
});

test('cancellation queues even partial rendition keys after jobs are fenced', async () => {
  const operations: { statement: string; args: unknown[] }[] = [];
  const sql = {
    query: async (statement: string, args: unknown[]) => {
      operations.push({ statement, args });
      return {
        rows: [
          {
            id: mediaId,
            kind: 'floor_plan',
            original_key: `originals/${mediaId}.png`,
            variants: {},
            feed_photo_position: null,
          },
        ],
      };
    },
  } as unknown as Sql;
  assert.equal(await retireActiveEditMedia(sql, editId), 1);
  assert.match(operations[0]!.statement, /j.lease_until<=clock_timestamp/);
  assert.match(operations[0]!.statement, /FOR UPDATE OF j SKIP LOCKED/);
  assert.deepEqual(operations[0]!.args, [editId]);
  assert.match(
    operations[1]!.statement,
    /INSERT INTO professional_photo_cleanup/,
  );
  assert.deepEqual(operations[1]!.args, [
    mediaId,
    [
      `originals/${mediaId}.png`,
      `processed/${mediaId}/thumb.webp`,
      `processed/${mediaId}/small.webp`,
      `processed/${mediaId}/large.webp`,
      `processed/${mediaId}/avif.avif`,
    ],
    true,
  ]);
  assert.deepEqual(
    operations.slice(2).map(({ args }) => args),
    [[mediaId], [mediaId]],
  );
});

test('retiring live photos requires each requested ready photo to belong to the listing', async () => {
  const operations: string[] = [];
  const sql = {
    query: async (statement: string, args: unknown[]) => {
      operations.push(statement);
      assert.deepEqual(args, [listingId, [mediaId]]);
      return { rows: [] };
    },
  } as unknown as Sql;
  await assert.rejects(
    retireListingMedia(sql, listingId, [mediaId]),
    /Список медиа объявления изменился/,
  );
  assert.equal(operations.length, 1);
  assert.match(operations[0]!, /m.listing_id=\$1.*m.state='ready'/);
});

test('draft file type changes keep the same asset and prepare fresh variants in both directions', async () => {
  const original = `originals/${mediaId}.png`;
  const legacy = `processed/${mediaId}/small.webp`;
  const bytes = await sharp({
    create: { width: 96, height: 72, channels: 3, background: '#385a65' },
  })
    .png()
    .toBuffer();
  const objects = new Map<string, Buffer>([
    [original, bytes],
    [legacy, Buffer.from('published rendition')],
  ]);
  const photo: {
    id: string;
    original_key: string;
    kind: 'photo' | 'floor_plan';
    content_sha256: string;
    ready: boolean;
    can_change_kind: boolean;
  } = {
    id: mediaId,
    original_key: original,
    kind: 'photo',
    content_sha256: 'a'.repeat(64),
    ready: true,
    can_change_kind: true,
  };
  let version = 3;
  let destinationCount = 0;
  let duplicate = false;
  const operations: string[] = [];
  const sql = {
    query: async (statement: string, args: unknown[]) => {
      operations.push(statement);
      if (statement.startsWith('UPDATE media SET kind=')) {
        assert.equal(args[0], mediaId);
        photo.kind = args[1] as typeof photo.kind;
      }
      if (statement.startsWith('UPDATE listings SET version=')) version++;
    },
  } as unknown as Sql;
  const service = new Media(
    {
      transaction: async (run: (transaction: Sql) => unknown) => run(sql),
      rows: async (statement: string) =>
        statement.startsWith('SELECT count(*)')
          ? [{ count: String(destinationCount), duplicate }]
          : [photo],
    } as never,
    { get: async () => ({ id: listingId, status: 'draft', version }) } as never,
    {
      get: async (key: string) => {
        assert.equal(key, original);
        return objects.get(key)!;
      },
      put: async (key: string, data: Buffer) => objects.set(key, data),
    } as never,
    {} as never,
    { history: async () => {} } as never,
    {} as never,
  );
  const setKind = (kind: typeof photo.kind, expectedVersion = version) =>
    service.setKind(seller, listingId, mediaId, {
      version: expectedVersion,
      kind,
    });

  await assert.rejects(setKind('floor_plan', 2), ConflictException);
  photo.ready = false;
  await assert.rejects(setKind('floor_plan'), ConflictException);
  photo.ready = true;
  destinationCount = 100;
  await assert.rejects(setKind('floor_plan'), ConflictException);
  destinationCount = 1;
  duplicate = true;
  await assert.rejects(setKind('floor_plan'), ConflictException);
  assert.equal(objects.size, 2);

  destinationCount = 0;
  duplicate = false;
  assert.deepEqual(await setKind('floor_plan'), { version: 4 });
  assert.equal(photo.kind, 'floor_plan');
  assert(objects.has(`processed/${mediaId}/reclassified/small.webp`));
  assert.equal(objects.get(legacy)?.toString(), 'published rendition');
  assert(!operations.some((statement) => statement.includes('row_number()')));

  destinationCount = 21;
  await assert.rejects(setKind('photo'), ConflictException);
  destinationCount = 20;
  assert.deepEqual(await setKind('photo'), { version: 5 });
  assert.equal(photo.kind, 'photo');
  assert(objects.has(`processed/${mediaId}/raui-v1/reclassified/small.webp`));
  assert(!objects.has(`processed/${mediaId}/raui-v1/reclassified/avif.avif`));
  assert(
    operations.some((statement) => statement.includes('ORDER BY (m.id=$2)')),
  );
});

test('active edit validates proposed file types and regenerates only the converted asset', async () => {
  const coverId = '55555555-5555-4555-8555-555555555555';
  const asset = {
    id: mediaId,
    original_key: `originals/${mediaId}.jpg`,
    content_sha256: 'a'.repeat(64),
    kind: 'photo',
    listed: true,
    ready: true,
    can_change_kind: true,
  };
  const operations: { statement: string; args: unknown[] }[] = [];
  const sql = {
    query: async (statement: string, args: unknown[]) => {
      operations.push({ statement, args });
      return { rows: [asset, { ...asset, id: coverId }] };
    },
  } as unknown as Sql;
  const selection = activeEditMediaSchema.parse({
    photoIds: [coverId],
    floorPlanIds: [mediaId],
    rotations: { [mediaId]: 90 },
  });
  const validated = await validateActiveEditMedia(
    sql,
    listingId,
    editId,
    selection,
    1,
  );
  assert.deepEqual(validated.removed, []);
  assert.deepEqual(validated.kindChanges, [{ asset, kind: 'floor_plan' }]);
  await assert.rejects(
    validateActiveEditMedia(sql, listingId, editId, selection, 5),
    BadRequestException,
  );
  asset.can_change_kind = false;
  await assert.rejects(
    validateActiveEditMedia(sql, listingId, editId, selection, 1),
    ConflictException,
  );
  asset.can_change_kind = true;

  const changed: string[] = [];
  await applyActiveEditMedia(sql, listingId, editId, selection, 1, {
    async reclassifyReady(transaction, file, kind) {
      assert.equal(transaction, sql);
      changed.push(file.id + ':' + kind);
    },
  });
  assert.deepEqual(changed, [mediaId + ':floor_plan']);
  const order = operations.find(({ statement }) =>
    statement.includes('ORDINALITY'),
  );
  const rotations = JSON.stringify({ [mediaId]: 90 });
  assert.deepEqual(order?.args, [listingId, editId, [coverId], rotations]);
  const planRotation = operations.find(({ statement }) =>
    statement.includes('m.id=ANY($3::uuid[])'),
  );
  assert.deepEqual(planRotation?.args, [
    listingId,
    editId,
    [mediaId],
    rotations,
  ]);
  assert(!operations.some(({ statement }) => statement.startsWith('DELETE')));
});
