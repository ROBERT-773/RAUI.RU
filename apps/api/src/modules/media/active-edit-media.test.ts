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

function fixture(stagedCount = 0) {
  const writes: string[] = [];
  const operations: string[] = [];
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
    query: async (query: string) => operations.push(query),
  } as unknown as Sql;
  const service = new Media(
    {
      transaction: async (run: (transaction: Sql) => unknown) => run(sql),
      rows: async (query: string, values: unknown[]) => {
        if (query.includes('FROM listing_active_edits')) return [revision];
        if (query.includes('content_sha256=$3')) return [];
        if (query.includes('count(*)')) return [{ count: String(stagedCount) }];
        if (query.startsWith('INSERT INTO media')) {
          assert.match(query, /active_edit_id/);
          assert.equal(values[1], editId);
          operations.push(query);
          return [{ id: values[0], state: 'queued' }];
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
      put: async (key: string) => writes.push(key),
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
        return work(sql);
      },
    } as never,
  );
  return { service, response, headers, writes, operations, revision };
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
  const { service, writes, operations } = fixture();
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
  assert.ok(
    operations.some((operation) =>
      operation.includes('INSERT INTO media_jobs'),
    ),
  );
  assert.ok(
    operations.every((operation) => !operation.includes('UPDATE listings ')),
  );
});

test('a private edit lists variant metadata without returning its storage key', async () => {
  const { service } = fixture();
  const [file] = await service.listActiveEdit(seller, editId);
  assert.deepEqual(file?.variants, {
    small: { width: 16, height: 16, mime: 'image/webp' },
  });
});

test('staged floor plans are capped before writing a file to storage', async () => {
  const { service, writes } = fixture(100);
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
