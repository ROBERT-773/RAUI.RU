import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomaticModeration } from './modules/trust/automatic-moderation';
import type { RuleFinding } from './modules/trust/rules';

const listing = {
  id: 'listing',
  seller_id: 'seller',
  property_id: 'property',
  source_id: 'source',
  organization_id: null,
  status: 'moderation',
  version: 2,
};

function fixture({
  photos = [],
  videoUrl,
  findings = [],
  description = 'Описание объекта.',
}: {
  photos?: string[];
  videoUrl?: string;
  findings?: RuleFinding[];
  description?: string;
}) {
  const decisions: string[] = [];
  const writes: string[] = [];
  const sql = {
    query: async (query: string) => {
      writes.push(query);
      if (query.includes("SET state='rejected'")) decisions.push('reject');
    },
  };
  const subject = {
    db: {
      transaction: async (run: (tx: typeof sql) => Promise<boolean>) =>
        run(sql),
      rows: async (query: string) => {
        if (query.includes('SELECT c.id,c.listing_id'))
          return [
            {
              id: 'case',
              listing_id: listing.id,
              seller_id: listing.seller_id,
              property_id: listing.property_id,
            },
          ];
        if (query.includes('SELECT * FROM listings'))
          return [
            {
              ...listing,
              ...(videoUrl && { terms: { externalMedia: { videoUrl } } }),
            },
          ];
        if (query.includes('SELECT id FROM moderation_cases'))
          return [{ id: 'case' }];
        if (query.includes('SELECT kind FROM listing_sources'))
          return [{ kind: 'direct' }];
        if (query.includes('SELECT findings FROM trust_assessments'))
          return [{ findings }];
        throw new Error('Unexpected query: ' + query);
      },
    },
    trust: {
      snapshot: async () => ({
        description,
        factHash: 'facts',
        media: photos.map((id) => ({ id })),
      }),
    },
    quotas: {
      lockSeller: async () => ({ id: listing.seller_id, role: 'agent' }),
    },
    publications: {
      approveModerated: async () => {
        decisions.push('approve');
      },
    },
    audit: { history: async () => {} },
  };
  return {
    decisions,
    writes,
    once: () => Reflect.apply(AutomaticModeration.prototype.once, subject, []),
  };
}

test('automatic moderation leaves photo and video submissions for staff review', async () => {
  for (const media of [
    { photos: ['photo'] },
    { videoUrl: 'https://video.example.com/property' },
  ]) {
    const moderation = fixture(media);
    assert.equal(await moderation.once(), true);
    assert.deepEqual(moderation.decisions, []);
    assert.ok(
      moderation.writes.some((query) => query.includes('SET auto_checked_at=')),
    );
  }
});

test('automatic moderation rejects clear errors even with unreviewed media', async () => {
  const moderation = fixture({
    photos: ['photo'],
    videoUrl: 'https://video.example.com/property',
    findings: [{ code: 'missing_title', severity: 'block', confidence: 1 }],
  });
  assert.equal(await moderation.once(), true);
  assert.deepEqual(moderation.decisions, ['reject']);
});
