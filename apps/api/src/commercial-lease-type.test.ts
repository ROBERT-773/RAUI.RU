import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OpenAPIObject } from '@nestjs/swagger';
import { z } from 'zod';
import { enrichOpenApi } from './common/openapi';
import type { Actor } from './common/security';
import { listingForm } from './modules/listings/form-drafts';
import { createListingSchema, Listings } from './modules/listings/listings';
import {
  indexQuery,
  searchSchema,
  searchWithoutCursorSchema,
} from './modules/search/contracts';
import { listingMapping } from './modules/search/index';
import { documentOf, type PublicRow, Search } from './modules/search/search';

const id = '11111111-1111-4111-8111-111111111111';

test('lease type is explicit and optional in manual drafts and listing terms', () => {
  const form = {
    step: 0,
    category: 'commercial',
    deal: 'long_rent',
    region: '',
    organizationId: '',
    locality: '',
    address: '',
    longitude: '',
    latitude: '',
    attributes: {},
    title: '',
    price: '',
    terms: {},
  };
  assert.deepEqual(listingForm.parse(form).terms, {});
  for (const commercialLeaseType of ['direct', 'sublease']) {
    const terms = { commercialLeaseType };
    assert.deepEqual(listingForm.parse({ ...form, terms }).terms, terms);
    for (const incompatible of [
      { ...form, category: 'apartment' },
      { ...form, deal: 'sale' },
      { ...form, deal: 'short_rent' },
    ]) {
      assert.equal(
        listingForm.safeParse({ ...incompatible, terms }).success,
        false,
      );
    }
  }
  for (const commercialLeaseType of ['', 'other', true, null]) {
    const terms = { commercialLeaseType };
    assert.equal(listingForm.safeParse({ ...form, terms }).success, false);
    assert.equal(
      createListingSchema.safeParse({
        propertyId: id,
        dealType: 'long_rent',
        terms,
      }).success,
      false,
    );
  }
});

test('an active commercial lease change goes to moderation and preserves current terms', async () => {
  const actor: Actor = {
    id,
    role: 'owner',
    session_id: id,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  };
  const listing = {
    id,
    version: 3,
    title: 'Офис в центре',
    deal_type: 'long_rent',
    seller_id: id,
    status: 'published',
    terms: { commercialLeaseType: 'direct', contactMode: 'messages' },
  };
  const property = {
    version: 1,
    category_code: 'commercial',
    attributes: { commercial_property_type: 'Офис', area: 40 },
  };
  const revisionId = '22222222-2222-4222-8222-222222222222';
  const caseId = '33333333-3333-4333-8333-333333333333';
  let proposedTerms: unknown;
  let proposedTitle: string | undefined;
  let submittedFields: { title?: string } | undefined;
  const service = Object.assign(Object.create(Listings.prototype) as object, {
    activeEditListing: async () => ({ listing, property }),
    openActiveEdit: async () => undefined,
    validateActiveEdit: async (_sql: object, proposed: typeof listing) => {
      proposedTerms = proposed.terms;
      proposedTitle = proposed.title;
      return 1;
    },
    idem: {
      run: async (
        _actor: Actor,
        _scope: string,
        _key: string,
        _input: unknown,
        operation: (sql: object) => unknown,
      ) =>
        operation({
          query: async (sql: string) => ({
            rows: sql.includes('FROM users')
              ? [{ id }]
              : sql.includes('FROM listing_sources')
                ? [{ kind: 'direct' }]
                : [],
          }),
        }),
    },
    audit: { history: async () => undefined },
    db: {
      rows: async (statement: string, params: unknown[]) => {
        if (statement.includes('INSERT INTO listing_active_edits'))
          return [
            {
              id: revisionId,
              state: 'draft',
              version: 1,
              fields: (submittedFields = JSON.parse(String(params[4]))),
            },
          ];
        if (statement.includes('INSERT INTO moderation_cases'))
          return [{ id: caseId }];
        throw new Error('Unexpected SQL: ' + statement);
      },
    },
  }) as unknown as Listings;
  const terms = { ...listing.terms, commercialLeaseType: 'sublease' };
  const edit = { version: 3, propertyVersion: 1, terms };
  const result = await service.saveActiveEdit(actor, id, edit, 'sublease');
  assert.equal(result.state, 'pending');
  assert.deepEqual(proposedTerms, terms);
  assert.equal(proposedTitle, listing.title);
  const cleared = await service.saveActiveEdit(
    actor,
    id,
    { ...edit, title: '  ' },
    'clear-title',
  );
  assert.equal(cleared.state, 'pending');
  assert.equal(proposedTitle, 'Офис, 40 м²');
  assert.equal(submittedFields?.title, proposedTitle);
  assert.equal(listing.title, 'Офис в центре');
  assert.equal(listing.terms.commercialLeaseType, 'direct');
  await assert.rejects(
    service.saveActiveEdit(actor, id, { ...edit, dealType: 'sale' }, 'sale'),
    /Lease type applies to long-term commercial rentals/,
  );
  property.category_code = 'apartment';
  await assert.rejects(
    service.saveActiveEdit(actor, id, edit, 'residential'),
    /Lease type applies to long-term commercial rentals/,
  );
});

test('commercial lease search and saved filters combine enum alternatives with rate and finish', () => {
  const definition = {
    category: 'commercial',
    dealType: 'long_rent',
    commercialLeaseTypes: ['sublease', 'direct'],
    commercialRentPricePerM2Year: { max: 24_000 },
    attributes: { commercial_finish: 'Офисная отделка' },
  };
  for (const schema of [searchSchema, searchWithoutCursorSchema]) {
    assert.deepEqual(schema.parse(definition).commercialLeaseTypes, [
      'direct',
      'sublease',
    ]);
    assert.deepEqual(
      schema.parse({
        ...definition,
        commercialLeaseTypes: ['direct', 'direct'],
      }).commercialLeaseTypes,
      ['direct'],
    );
    for (const invalid of [
      { category: undefined },
      { category: 'parking' },
      { dealType: 'sale' },
      { dealType: 'short_rent' },
      { commercialLeaseTypes: [] },
      { commercialLeaseTypes: ['direct', 'direct', 'sublease'] },
      { commercialLeaseTypes: ['other'] },
      { commercialLeaseTypes: 'direct' },
    ]) {
      assert.equal(
        schema.safeParse({
          category: 'commercial',
          dealType: 'long_rent',
          commercialLeaseTypes: ['direct'],
          ...invalid,
        }).success,
        false,
      );
    }
    const request = z.toJSONSchema(schema, { io: 'input' });
    const declared = request.properties?.commercialLeaseTypes;
    assert.ok(declared && typeof declared === 'object');
    assert.deepEqual(declared.items, {
      type: 'string',
      enum: ['direct', 'sublease'],
    });
    assert.match(
      JSON.stringify(request.allOf),
      /"required":\["commercialLeaseTypes"\].*?"required":\["category","dealType"\],"properties":\{"category":\{"enum":\["commercial"\]\},"dealType":\{"enum":\["long_rent"\]\}/,
    );
  }
  const { bool } = indexQuery(searchSchema.parse(definition));
  assert.ok(
    bool.filter.some(
      (filter) =>
        JSON.stringify(filter) ===
        '{"terms":{"commercial_lease_type":["direct","sublease"]}}',
    ),
  );
  assert.match(JSON.stringify(bool.filter), /"price_per_m2":\{"lte":2000\}/);
  assert.match(
    JSON.stringify(bool.filter),
    /"attributes.code":"commercial_finish".*?"attributes.keyword":"Офисная отделка"/,
  );
  assert.deepEqual(listingMapping.mappings.properties.commercial_lease_type, {
    type: 'keyword',
  });
});

test('commercial lease documents and live eligibility exclude unrecorded or stale values', async () => {
  const row: PublicRow = {
    id,
    title: 'Офис',
    description: '',
    price: 90_000,
    price_per_m2: 1_500,
    deal_type: 'long_rent',
    category: 'commercial',
    address: 'Москва',
    locality: 'Москва',
    district: 'Центр',
    longitude: 37,
    latitude: 55,
    attributes: {},
    published_at: new Date(),
    seller_type: 'owner',
    source_type: 'direct',
  };
  assert.equal(documentOf(row).commercial_lease_type, undefined);
  assert.equal(
    documentOf({ ...row, commercial_lease_type: 'sublease' })
      .commercial_lease_type,
    'sublease',
  );
  for (const skipped of [
    { commercial_lease_type: 'other' },
    { commercial_lease_type: 'direct', category: 'apartment' },
    { commercial_lease_type: 'direct', deal_type: 'sale' },
  ]) {
    assert.equal(
      documentOf({ ...row, ...skipped }).commercial_lease_type,
      undefined,
    );
  }
  const calls: { sql: string; values: unknown[] }[] = [];
  const search = new Search(
    {
      rows: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        return [];
      },
    } as unknown as ConstructorParameters<typeof Search>[0],
    {} as ConstructorParameters<typeof Search>[1],
    {} as ConstructorParameters<typeof Search>[2],
    {} as ConstructorParameters<typeof Search>[3],
    {} as ConstructorParameters<typeof Search>[4],
  );
  const input = searchSchema.parse({
    category: 'commercial',
    dealType: 'long_rent',
    commercialLeaseTypes: ['direct', 'sublease'],
  });
  await search.eligible([id], input);
  await search.eligible([id], input, 'marker');
  assert.equal(calls.length, 2);
  for (const { sql, values } of calls) {
    assert.match(
      sql,
      /FROM listings l WHERE l.id=v.id AND l.terms->>'commercialLeaseType'=ANY\(\$\d+::text\[\]\)/,
    );
    assert.ok(
      values.some((value) => JSON.stringify(value) === '["direct","sublease"]'),
    );
  }
});

test('the public detail OpenAPI exposes optional declared lease type', () => {
  const path = '/v1/listings/{id}/public';
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: { [path]: { get: { responses: {} } } },
  };
  enrichOpenApi(document);
  const response = document.paths[path]!.get!.responses!['200'];
  assert.ok(response && 'content' in response);
  const schema = response.content!['application/json']!.schema;
  assert.ok(schema && 'properties' in schema);
  const declared = schema.properties?.commercialLeaseType;
  assert.ok(declared && 'enum' in declared);
  assert.deepEqual(declared.enum, ['direct', 'sublease']);
  assert.ok(!schema.required?.includes('commercialLeaseType'));
});
