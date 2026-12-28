import { test } from 'node:test';
import { requireValidPartnerCommission } from './modules/listings/partner-commission';
import {
  cleanListingAttributes,
  listingCardTitle,
  listingFieldRule,
} from '@raui/types/product';
import { Geo, addressSchema } from './modules/geo/geo';
import assert from 'node:assert/strict';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import {
  acceptance,
  documentAcceptance,
} from './test-helpers/registration-acceptance';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  hash,
  passwordHash,
  passwordMatches,
  type Actor,
} from './common/security';
import { Properties } from './modules/properties/properties';
import {
  activeEditFields,
  assertTransition,
  createListingSchema,
  fields,
  Listings,
  patchListingSchema,
  publicRentalTerms,
  publicSaleTerms,
} from './modules/listings/listings';
import { validateAttributes } from './modules/catalog/catalog';
import {
  cleanManualTerms,
  requireManualAttributes,
  requireManualScenario,
  requireManualTerms,
} from './common/manual-listing';
import { validNewBuildSaleContract } from './common/new-build-facts';
import {
  publicRoomAttributes,
  validateManualRoomArea,
  validateOfferedRoomCount,
  validateRoomAttributes,
} from './common/room-attributes';
import {
  listingExternalMediaChanges,
  listingTermsForWrite,
  listingWithExternalMedia,
  readListingExternalMedia,
} from './modules/listings/external-media';
import {
  Media,
  validateImage,
  uploadSchema,
  listingUploadSchema,
  activeEditUploadSchema,
} from './modules/media/media';
import { convertListingHeif } from './modules/media/listing-heif';
import { photoScenes } from './modules/media/photo-scene';
import { envSchema } from './config';
import sharp from 'sharp';
import { enrichOpenApi } from './common/openapi';
import type {
  OpenAPIObject,
  ReferenceObject,
  SchemaObject,
} from '@nestjs/swagger';
import { migrate } from './modules/database/migrate';
import type { Pool } from 'pg';
import { Database } from './modules/database/database';
import { RegionCatalogue, loadRegionDocuments } from './modules/geo/regions';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import {
  ListingFormDrafts,
  saveListingForm,
} from './modules/listings/form-drafts';

test('a stale wizard account cannot save or create under a different signed-in actor', async () => {
  const actor: Actor = {
    id: '167407a7-acc3-49ad-9a7b-8b78efdc3927',
    role: 'owner',
    session_id: 'session',
    email_verified_at: '2026-01-01',
    phone_verified_at: '2026-01-01',
    registration_approval_state: 'approved',
  };
  const accountUserId = 'c0c6190a-4b79-47ec-a927-ed30c019aed8';
  const id = '18af2e6a-46a9-4c5c-b425-52091fbc0414';
  const form = {
    step: 1,
    category: 'secondary',
    deal: 'sale',
    region: 'moskva',
    organizationId: '',
    locality: 'Москва',
    address: 'Москва, Лесная улица, 9',
    longitude: '',
    latitude: '',
    attributes: {},
    title: '',
    price: '',
    terms: {},
  };
  const drafts = new ListingFormDrafts({} as never);
  assert.throws(
    () => drafts.save(actor, id, { version: 0, form, accountUserId }),
    ForbiddenException,
  );
  const listings = new Listings(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  await assert.rejects(
    listings.create(
      actor,
      { propertyId: id, dealType: 'sale', accountUserId },
      undefined,
    ),
    ForbiddenException,
  );
});

test('new manual listings accept descriptions up to 3000 characters', () => {
  const listing = {
    propertyId: '4c4a0f53-bdf2-4551-9ea1-4522c6129713',
    dealType: 'sale',
  };
  const description = 'а'.repeat(3000);
  assert.equal(
    createListingSchema.safeParse({ ...listing, description }).success,
    true,
  );
  assert.equal(
    createListingSchema.safeParse({
      ...listing,
      description: description + ' ',
    }).success,
    false,
  );
});

test('unfinished forms keep incomplete input but reject unsupported scenarios and hidden terms', () => {
  const form = {
    step: 0,
    category: '',
    deal: '',
    region: '',
    organizationId: '',
    locality: '',
    address: '',
    longitude: '',
    latitude: '',
    attributes: { area: '1,', description: 'я'.repeat(3000) },
    title: '',
    price: '',
    terms: {},
  };
  const save = (changes: object) =>
    saveListingForm.safeParse({ version: 0, form: { ...form, ...changes } });
  assert.equal(save({}).success, true);
  const stay = { deal: 'short_rent', category: 'room' };
  const times = { checkInTime: '15:30', checkOutTime: '11:00' };
  assert.equal(save({ ...stay, terms: times }).success, true);
  assert.equal(
    save({ ...stay, terms: { checkOutTime: '09:00' } }).success,
    true,
  );
  assert.equal(
    save({ ...stay, terms: { checkInTime: '25:30' } }).success,
    false,
  );
  assert.equal(save({ terms: times }).success, false);
  assert.equal(
    save({ ...stay, deal: 'long_rent', terms: times }).success,
    false,
  );
  assert.equal(save({ deal: 'unexpected' }).success, false);
  assert.equal(save({ category: 'unknown', deal: 'sale' }).success, false);
  assert.equal(
    save({ attributes: { description: 'я'.repeat(3001) } }).success,
    false,
  );
  assert.equal(
    save({ attributes: { other: 'я'.repeat(2001) } }).success,
    false,
  );
  assert.equal(
    save({
      deal: 'long_rent',
      category: 'room',
      terms: { commercialVat: 'exempt' },
    }).success,
    false,
  );
  assert.equal(
    save({ deal: 'short_rent', category: 'commercial' }).success,
    false,
  );
  for (const category of ['secondary', 'new_build']) {
    assert.throws(
      () => requireManualScenario('long_rent', category),
      BadRequestException,
    );
    assert.doesNotThrow(() => requireManualScenario('sale', category));
  }
  for (const category of ['parking', 'land', 'commercial'])
    assert.throws(
      () => requireManualScenario('short_rent', category),
      BadRequestException,
    );
});

test('manual publication requires only applicable fields present in the real catalog', () => {
  const defs = ['area', 'rooms', 'floor', 'floors', 'kitchen_area'].map(
    (code) => ({ code }),
  );
  const studio = { area: 44, rooms: 0, floor: 0, floors: 14 };
  assert.doesNotThrow(() =>
    requireManualAttributes('sale', 'apartment', studio, undefined, defs),
  );
  assert.doesNotThrow(() =>
    requireManualAttributes('sale', 'apartment', { area: 45 }),
  );
  assert.doesNotThrow(() =>
    requireManualAttributes('sale', 'apartment', { area: 45 }, undefined, [
      { code: 'area' },
    ]),
  );
  for (const code of Object.keys(studio)) {
    const incomplete = Object.fromEntries(
      Object.entries(studio).filter(([key]) => key !== code),
    );
    assert.throws(
      () =>
        requireManualAttributes(
          'sale',
          'apartment',
          incomplete,
          undefined,
          defs,
        ),
      BadRequestException,
    );
  }
  for (const invalid of [
    { floor: 15 },
    { rooms: 1.5 },
    { living_area: 50 },
    { highway: 'Москва' },
  ])
    assert.throws(
      () =>
        requireManualAttributes('sale', 'apartment', { ...studio, ...invalid }),
      BadRequestException,
    );
  assert.throws(
    () =>
      requireManualAttributes('sale', 'commercial', {
        commercial_property_type: 'Склад',
        commercial_hotel_rooms: 3,
      }),
    BadRequestException,
  );
  assert.throws(
    () => requireManualTerms('sale', 'apartment', {}, true),
    BadRequestException,
  );
  assert.doesNotThrow(() => requireManualTerms('sale', 'land', {}, true));
});

test('new builds can retain or omit a sale type, secondary sales still require it', () => {
  requireManualTerms('sale', 'new_build', {}, true);
  for (const saleType of ['direct', 'alternative']) {
    const terms = { saleType };
    requireManualTerms('sale', 'new_build', terms, true);
    assert.deepEqual(cleanManualTerms('sale', 'new_build', terms), terms);
  }
  assert.throws(
    () =>
      requireManualTerms('sale', 'new_build', { saleType: 'unknown' }, true),
    BadRequestException,
  );
  assert.throws(
    () => requireManualTerms('sale', 'secondary', {}, true),
    BadRequestException,
  );
});

test('only manual flat publication can omit a catalog-required kitchen area', async () => {
  const definitions = ['area', 'rooms', 'floor', 'floors', 'kitchen_area'].map(
    (code) => ({ code, kind: 'number', required: true, options: [] }),
  );
  const service = Object.assign(Object.create(Properties.prototype) as object, {
    catalog: { definitions: async () => definitions },
    geo: { read: async () => ({ id: 'address' }) },
  }) as unknown as Properties;
  const sql = {} as Parameters<Properties['complete']>[1];
  const flat = { area: 44, rooms: 0, floor: 0, floors: 14 };
  const check = (category: string, deal?: string, attributes = flat) =>
    service.complete(
      {
        id: 'flat',
        created_by: 'owner',
        organization_id: null,
        category_code: category,
        address_id: 'address',
        building_id: null,
        floor_id: null,
        version: 1,
        attributes,
      },
      sql,
      deal,
    );
  for (const category of [
    'apartment',
    'aparthotel',
    'secondary',
    'new_build',
  ]) {
    for (const deal of category === 'secondary' || category === 'new_build'
      ? ['sale']
      : ['sale', 'long_rent', 'short_rent']) {
      await check(category, deal);
      for (const kitchen_area of [0, 8.5, 44]) {
        const values = { ...flat, kitchen_area };
        await check(category, deal, values);
      }
      for (const kitchen_area of [-1, 45, '8']) {
        const values = { ...flat, kitchen_area };
        await assert.rejects(check(category, deal, values), /kitchen_area/);
      }
    }
    await assert.rejects(check(category), /Required attribute: kitchen_area/);
  }
  await assert.rejects(
    check('house', 'sale'),
    /Required attribute: kitchen_area/,
  );
  assert.equal(Object.hasOwn(flat, 'kitchen_area'), false);
  assert.ok(definitions.every((field) => field.required));
});

test('short lets validate both real calendar dates and the minimum stay while drafts may be partial', () => {
  const terms = {
    guestCapacity: 1,
    minimumNights: 2,
    availableFrom: '2028-02-28',
    availableUntil: '2028-03-01',
  };
  const check = (input: Record<string, unknown>, publish = true) =>
    requireManualTerms('short_rent', 'apartment', input, publish);
  check(terms);
  check({ availableFrom: '2028-02-28' }, false);
  for (const invalid of [
    { minimumNights: 2 },
    { guestCapacity: 1 },
    { ...terms, guestCapacity: 1.5 },
    { ...terms, minimumNights: 366 },
    { ...terms, availableUntil: '2028-02-29' },
    { ...terms, availableUntil: '2028-02-28' },
    { ...terms, availableFrom: '2027-02-29' },
    { guestCapacity: 1, minimumNights: 1, availableUntil: '2028-03-01' },
  ])
    assert.throws(() => check(invalid), BadRequestException);
});

test('arrival and departure are independent local times for short residential stays only', () => {
  const required = { guestCapacity: 2, minimumNights: 1 };
  const hours = { checkInTime: '23:59', checkOutTime: '00:00' };
  for (const category of [
    'apartment',
    'room',
    'aparthotel',
    'house',
    'townhouse',
  ]) {
    for (const times of [
      {},
      hours,
      { checkInTime: '00:00' },
      { checkOutTime: '23:59' },
      { checkInTime: '12:00', checkOutTime: '12:00' },
    ]) {
      requireManualTerms(
        'short_rent',
        category,
        { ...required, ...times },
        true,
      );
      assert.deepEqual(publicRentalTerms('short_rent', times, category), times);
      assert.deepEqual(cleanManualTerms('short_rent', category, times), times);
    }
  }
  for (const [deal, category] of [
    ['sale', 'apartment'],
    ['long_rent', 'room'],
    ['short_rent', 'secondary'],
    ['short_rent', 'new_build'],
    ['short_rent', 'land'],
    ['short_rent', 'commercial'],
    ['short_rent', 'parking'],
    ['short_rent', 'other'],
  ] as const) {
    assert.throws(
      () => requireManualTerms(deal, category, hours),
      BadRequestException,
    );
    assert.deepEqual(cleanManualTerms(deal, category, hours), {});
    assert.deepEqual(publicRentalTerms(deal, hours, category), {});
  }
  for (const key of ['checkInTime', 'checkOutTime']) {
    for (const invalid of [
      '',
      '9:00',
      '00:0',
      '12:60',
      '24:00',
      '00:00:00',
      '11:30Z',
      ' 10:30',
      '12:00\n',
      1200,
      false,
      null,
    ]) {
      const terms = { [key]: invalid };
      assert.equal(fields.terms.safeParse(terms).success, false);
      assert.equal(activeEditFields.safeParse({ terms }).success, false);
      assert.throws(
        () => requireManualTerms('short_rent', 'house', terms),
        BadRequestException,
      );
      assert.deepEqual(publicRentalTerms('short_rent', terms, 'house'), {});
    }
  }
});

test('vacantFrom is an optional calendar date for long apartment rentals only', () => {
  const date = { vacantFrom: '2028-02-29' };
  requireManualTerms(
    'long_rent',
    'apartment',
    { utilitiesIncluded: true },
    true,
  );
  requireManualTerms(
    'long_rent',
    'apartment',
    { ...date, utilitiesIncluded: true },
    true,
  );
  assert.deepEqual(publicRentalTerms('long_rent', date, 'apartment'), date);
  for (const [mode, category] of [
    ['sale', 'apartment'],
    ['short_rent', 'apartment'],
    ['long_rent', 'room'],
    ['long_rent', 'aparthotel'],
    ['long_rent', 'house'],
    ['long_rent', 'commercial'],
  ] as const) {
    assert.throws(
      () => requireManualTerms(mode, category, date),
      BadRequestException,
    );
    assert.deepEqual(publicRentalTerms(mode, date, category), {});
    assert.deepEqual(cleanManualTerms(mode, category, date), {});
  }
  for (const vacantFrom of [
    '',
    '0000-01-01',
    '2027-02-29',
    '2028-13-01',
    '2028-01-00',
    '01.01.2028',
    '2028-01-01T00:00:00Z',
    1,
    null,
  ]) {
    const terms = { vacantFrom };
    assert.equal(fields.terms.safeParse(terms).success, false);
    assert.equal(activeEditFields.safeParse({ terms }).success, false);
    assert.throws(
      () => requireManualTerms('long_rent', 'apartment', terms),
      BadRequestException,
    );
    assert.deepEqual(publicRentalTerms('long_rent', terms, 'apartment'), {});
  }
  assert.throws(
    () =>
      requireManualTerms('long_rent', 'apartment', {
        availableFrom: date.vacantFrom,
      }),
    BadRequestException,
  );
  const schema = publicListingSchema().properties?.rentalTerms;
  assert.ok(schema && 'properties' in schema);
  const openDate = schema.properties?.vacantFrom;
  assert.ok(openDate && 'format' in openDate && openDate.format === 'date');
  assert.ok(!schema.required?.includes('vacantFrom'));
});

test('long-term apartment broker bonus is private and distinct from renter charges', () => {
  const tenant = {
    commissionPayer: 'tenant',
    commission: 35,
    utilitiesIncluded: false,
    utilitiesFullBill: true,
    prepayment: '3 месяца',
  };
  const terms = { ...tenant, rentalPartnerBonusPercent: 12.5 };
  for (const role of ['agent', 'agency'])
    requireValidPartnerCommission(terms, 'long_rent', role);
  for (const role of ['owner', 'buyer', 'developer'])
    assert.throws(
      () => requireValidPartnerCommission(terms, 'long_rent', role),
      BadRequestException,
    );
  requireManualTerms('long_rent', 'apartment', terms, true);
  assert.deepEqual(publicRentalTerms('long_rent', terms, 'apartment'), tenant);
  for (const value of [
    '1 месяц',
    '2 месяца',
    '3 месяца',
    '4 месяца и более',
    '3 месяца и более',
    'Без предоплаты',
  ]) {
    assert.equal(
      publicRentalTerms('long_rent', { prepayment: value }, 'apartment')
        .prepayment,
      value,
    );
  }
  for (const input of [
    { utilitiesIncluded: true, utilitiesFullBill: true },
    {
      utilitiesByMeter: true,
      utilitiesFullBill: true,
      utilitiesIncluded: false,
    },
    { utilitiesFullBill: true },
    { rentalPartnerBonusPercent: 100.01 },
    { rentalPartnerBonusPercent: -1 },
    { rentalPartnerBonusPercent: '0' },
  ])
    assert.throws(
      () => requireManualTerms('long_rent', 'apartment', input),
      BadRequestException,
    );
  const specific = {
    rentalPartnerBonusPercent: 0,
    utilitiesFullBill: true,
    utilitiesIncluded: false,
  };
  for (const mode of ['sale', 'short_rent']) {
    assert.deepEqual(cleanManualTerms(mode, 'apartment', specific), {});
    assert.throws(
      () => requireManualTerms(mode, 'apartment', specific),
      BadRequestException,
    );
  }
  assert.throws(
    () => requireManualTerms('long_rent', 'room', specific),
    BadRequestException,
  );
  assert.deepEqual(
    cleanManualTerms('long_rent', 'apartment', specific),
    specific,
  );
  const schema = publicListingSchema().properties?.rentalTerms;
  assert.ok(schema && 'properties' in schema);
  assert.equal(schema.properties?.rentalPartnerBonusPercent, undefined);
  assert.ok(schema.properties?.utilitiesFullBill);
});

test('new long-term housing publications require a utility choice while drafts and old agreements remain valid', () => {
  for (const category of [
    'apartment',
    'room',
    'aparthotel',
    'house',
    'townhouse',
  ]) {
    const publish = (terms: Record<string, unknown>) =>
      requireManualTerms('long_rent', category, terms, true);
    requireManualTerms('long_rent', category, {});
    assert.throws(() => publish({}), BadRequestException);
    assert.throws(
      () => publish({ utilitiesByMeter: false }),
      BadRequestException,
    );
    assert.throws(
      () => publish({ utilitiesIncluded: 'false' }),
      BadRequestException,
    );
    for (const terms of [
      { utilitiesIncluded: true },
      { utilitiesIncluded: false },
      { utilitiesByMeter: true },
    ]) {
      publish(terms);
      assert.deepEqual(publicRentalTerms('long_rent', terms, category), terms);
    }
    requireManualTerms(
      'long_rent',
      category,
      { commission: 35 },
      true,
      undefined,
      false,
    );
  }
  for (const category of ['land', 'parking'])
    requireManualTerms('long_rent', category, {}, true);
  requireManualTerms(
    'long_rent',
    'commercial',
    { commercialLeaseType: 'direct' },
    true,
  );
});

test('rental commission payer is optional for historical prices and cannot carry over into daily rentals', () => {
  const check = (terms: Record<string, unknown>, publish = true) =>
    requireManualTerms(
      'long_rent',
      'apartment',
      { utilitiesIncluded: false, ...terms },
      publish,
    );
  for (const commissionPayer of ['owner', 'tenant']) {
    for (const amount of [
      { commission: 0.01 },
      { commission: 50 },
      { commission: 100 },
      { commissionFixed: 19999.5 },
    ]) {
      const terms = { commissionPayer, ...amount };
      check(terms);
      assert.deepEqual(publicRentalTerms('long_rent', terms, 'room'), terms);
      assert.deepEqual(
        publicRentalTerms('long_rent', terms, 'commercial'),
        amount,
      );
      assert.deepEqual(publicRentalTerms('short_rent', terms, 'apartment'), {});
      assert.deepEqual(
        cleanManualTerms('short_rent', 'apartment', {
          ...terms,
          commissionMode: 'percent',
          utilitiesIncluded: true,
          utilitiesByMeter: false,
          prepayment: '1 месяц',
          longRentDuration: 'year_or_longer',
        }),
        {},
      );
    }
    for (const commissionMode of ['percent', 'fixed']) {
      check({ commissionPayer, commissionMode }, false);
      assert.throws(
        () => check({ commissionPayer, commissionMode }),
        BadRequestException,
      );
    }
    for (const amount of [
      { commission: 0 },
      { commission: 101 },
      { commission: 0.001 },
      { commissionFixed: -1 },
      { commissionFixed: 1.999 },
      { commission: '50' },
    ])
      assert.throws(
        () => check({ commissionPayer, ...amount }, false),
        BadRequestException,
      );
  }
  check({ commission: 0 });
  check({ commission: 30 });
  assert.throws(
    () => check({ commission: 50, commissionPayer: 'agent' }),
    BadRequestException,
  );
  assert.deepEqual(
    publicRentalTerms(
      'long_rent',
      { commission: 0, commissionPayer: 'tenant' },
      'apartment',
    ),
    { commission: 0 },
  );
  for (const [deal, category] of [
    ['short_rent', 'apartment'],
    ['sale', 'house'],
    ['long_rent', 'land'],
    ['long_rent', 'parking'],
    ['long_rent', 'commercial'],
  ] as const)
    assert.throws(
      () =>
        requireManualTerms(deal, category, {
          commission: 50,
          commissionPayer: 'owner',
        }),
      BadRequestException,
    );
});

test('commercial rental amounts and public rate follow the current price and area, without leaking data to other deals', () => {
  const terms = {
    commercialLeaseType: 'sublease',
    commercialVat: 'excluded',
    commercialExpenses: 'separate',
    commercialExpenseAmount: 0,
    commercialRatePerMetre: 1234.56,
  };
  assert.equal(fields.terms.safeParse(terms).success, true);
  for (const invalid of [
    { commercialVat: 'anything' },
    { commercialExpenses: 'other' },
    { commercialExpenseAmount: -1 },
    { commercialRatePerMetre: 0 },
    { commercialRatePerMetre: 0.001 },
  ])
    assert.equal(
      fields.terms.safeParse({ ...terms, ...invalid }).success,
      false,
    );
  requireManualTerms('long_rent', 'commercial', terms, true);
  assert.throws(
    () => requireManualTerms('long_rent', 'commercial', {}, true),
    BadRequestException,
  );
  assert.throws(
    () =>
      requireManualTerms('long_rent', 'commercial', {
        ...terms,
        commercialExpenses: 'included',
      }),
    BadRequestException,
  );
  assert.deepEqual(
    publicRentalTerms('long_rent', terms, 'commercial', {
      price: '100000',
      area: 60,
    }),
    {
      commercialVat: 'excluded',
      commercialExpenses: 'separate',
      commercialExpenseAmount: 0,
      commercialRatePerMetre: 1666.67,
    },
  );
  assert.deepEqual(publicRentalTerms('long_rent', terms, 'apartment'), {});
  assert.deepEqual(publicRentalTerms('short_rent', terms, 'apartment'), {});
  assert.deepEqual(
    cleanManualTerms('sale', 'commercial', {
      ...terms,
      contactName: 'Иван',
      externalMedia: {},
    }),
    { contactName: 'Иван', externalMedia: {} },
  );
});

test('explicit listing removal clears the offer text and terms without copying them into removal history', async () => {
  const actor: Actor = {
    id: 'owner',
    role: 'owner',
    session_id: 'session',
    email_verified_at: '2026-01-01',
    phone_verified_at: '2026-01-01',
    registration_approval_state: 'approved',
  };
  const id = '4c4a0f53-bdf2-4551-9ea1-4522c6129713';
  const writes: [string, unknown[]][] = [];
  const history: unknown[][] = [];
  const sql = {
    async query(statement: string, values: unknown[]) {
      writes.push([statement, values]);
    },
  };
  const listings = new Listings(
    {} as never,
    {
      get: async () => ({
        status: 'draft',
        version: 3,
        title: 'Private title',
        description: 'Private description',
        terms: { contactName: 'Private contact' },
      }),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {
      history: async (...args: unknown[]) => {
        history.push(args);
      },
    } as never,
    {
      run: async (
        _actor: unknown,
        _scope: unknown,
        _key: unknown,
        _body: unknown,
        work: (transaction: typeof sql) => unknown,
      ) => work(sql),
    } as never,
    {} as never,
  );
  await assert.rejects(
    listings.remove(actor, id, { version: 2 }, 'remove-1'),
    ConflictException,
  );
  assert.equal(writes.length, 0);

  assert.deepEqual(
    await listings.remove(actor, id, { version: 3 }, 'remove-1'),
    { id, deleted: true },
  );
  const [update, parameters] = writes[0]!;
  assert.match(update, /UPDATE listings SET deleted_at=/);
  assert.match(
    update,
    /title='Удалённое объявление',description='',terms='\{\}'::jsonb/,
  );
  assert.deepEqual(parameters, [id]);
  assert.deepEqual(history[0]?.slice(1), [
    actor.id,
    id,
    'listing.removed',
    { status: 'draft', version: 3 },
    { status: 'archived', deleted: true, version: 4 },
  ]);
});

test('only the draft PATCH schema accepts an explicit price removal', () => {
  const clear = { version: 1, price: null };
  assert.deepEqual(patchListingSchema.parse(clear), clear);
  assert.deepEqual(patchListingSchema.parse({ version: 1 }), { version: 1 });
  for (const price of [0, -1, 0.001, '']) {
    assert.equal(
      patchListingSchema.safeParse({ ...clear, price }).success,
      false,
    );
  }
  assert.equal(activeEditFields.safeParse({ price: null }).success, false);
  assert.equal(fields.price.safeParse(null).success, false);
});

test('editing a manual listing enforces the description limit without discarding legacy text', async () => {
  const actor: Actor = {
    id: 'seller',
    role: 'owner',
    session_id: 'session',
    email_verified_at: '2026-01-01',
    phone_verified_at: '2026-01-01',
    registration_approval_state: 'approved',
  };
  const legacyDescription = 'а'.repeat(3050);
  const listing = {
    version: 1,
    description: legacyDescription,
    status: 'draft',
  };
  const writes: unknown[][] = [];
  const database = {
    transaction: (run: (client: unknown) => unknown) => run({}),
    rows: (_statement: string, values: unknown[]) => {
      writes.push(values);
      return [{ ...listing, description: values[3] ?? legacyDescription }];
    },
  };
  const listings = new Listings(
    database as never,
    { get: async () => listing } as never,
    {} as never,
    {} as never,
    {} as never,
    { history: async () => {} } as never,
    {} as never,
    {} as never,
  );

  await assert.rejects(
    listings.patch(actor, 'listing', {
      version: 1,
      description: legacyDescription + 'б',
    }),
    BadRequestException,
  );
  assert.equal(writes.length, 0);
  const unchanged = await listings.patch(actor, 'listing', {
    version: 1,
    description: legacyDescription,
  });
  assert.equal(unchanged.description, legacyDescription);
  const shortened = 'б'.repeat(3000);
  const updated = await listings.patch(actor, 'listing', {
    version: 1,
    description: shortened,
  });
  assert.equal(updated.description, shortened);
});

test('listing links accept public HTTPS destinations and independent updates', () => {
  const videoUrl = 'https://video.example.com/watch?v=43#t=10';
  const virtualTourUrl = 'https://3d.example.com/tour/01';
  const value = listingExternalMediaChanges.parse({
    videoUrl: ' ' + videoUrl + ' ',
    virtualTourUrl,
  });
  assert.equal(value.videoUrl, videoUrl);
  for (const unsafe of [
    'javascript:alert(1)',
    '//video.example.com/v',
    'http://video.example.com/v',
    'https://person:secret@video.example.com/v',
    'https://localhost/v',
    'https://127.0.0.1/v',
    'https://169.254.1.1/',
    'https://[::1]/v',
    'https://router.local/v',
    'https://host.internal/v',
    'https://user.home.arpa/v',
    'https://video.example.com/with space',
    'https://video.example.com/line\nfeed',
    'https://video.example.com/\\path',
    'https://video.example.com/' + 'x'.repeat(2000),
  ])
    assert.equal(
      listingExternalMediaChanges.safeParse({ videoUrl: unsafe }).success,
      false,
      unsafe,
    );
  const saved = listingTermsForWrite(undefined, { deposit: 500 }, value);
  assert.deepEqual(saved, {
    deposit: 500,
    externalMedia: { videoUrl, virtualTourUrl },
  });
  assert.deepEqual(listingWithExternalMedia({ id: 'one', terms: saved }), {
    id: 'one',
    terms: { deposit: 500 },
    externalMedia: { videoUrl, virtualTourUrl },
  });
  assert.deepEqual(listingTermsForWrite(saved, { deposit: 200 }, undefined), {
    deposit: 200,
    externalMedia: { videoUrl, virtualTourUrl },
  });
  const one = listingTermsForWrite(saved, undefined, { videoUrl: null });
  assert.deepEqual(one, { deposit: 500, externalMedia: { virtualTourUrl } });
  assert.deepEqual(
    listingTermsForWrite(one, undefined, { virtualTourUrl: null }),
    { deposit: 500 },
  );
  assert.deepEqual(
    readListingExternalMedia({
      videoUrl: true,
      virtualTourUrl,
      privateNote: 'private',
    }),
    { virtualTourUrl },
  );
  assert.deepEqual(readListingExternalMedia('legacy scalar'), {});
});

test('public rental terms preserve explicit zero and false without exposing other keys', () => {
  const terms = {
    deposit: 0,
    commission: 0,
    utilitiesIncluded: false,
    guestCapacity: 4,
    minimumNights: 2,
    availableFrom: '2026-12-30',
    availableUntil: '2027-01-04',
    privateNote: 'private',
  };
  assert.deepEqual(publicRentalTerms('long_rent', terms), {
    deposit: 0,
    commission: 0,
    utilitiesIncluded: false,
  });
  assert.deepEqual(publicRentalTerms('short_rent', terms), {
    deposit: 0,
    guestCapacity: 4,
    minimumNights: 2,
    availableFrom: '2026-12-30',
    availableUntil: '2027-01-04',
  });
  assert.deepEqual(
    publicRentalTerms('short_rent', { availableFrom: '2026-12-30' }),
    {},
  );
  assert.deepEqual(publicRentalTerms('sale', terms), {});
  assert.deepEqual(publicRentalTerms('short_rent', { guestCapacity: '4' }), {});
});

test('long rentals expose their explicit duration separately from prepayment', () => {
  const longRentDuration = 'several_months';
  const terms = fields.terms.parse({ longRentDuration, prepayment: '1 месяц' });
  assert.equal(
    fields.terms.safeParse({ longRentDuration: '1 месяц' }).success,
    false,
  );
  assert.deepEqual(publicRentalTerms('long_rent', terms, 'room'), terms);
  for (const category of ['land', 'commercial', 'parking'])
    assert.deepEqual(publicRentalTerms('long_rent', terms, category), terms);
  assert.deepEqual(publicRentalTerms('short_rent', terms, 'room'), {});
  assert.deepEqual(
    publicRentalTerms('long_rent', { longRentDuration: 'unknown' }, 'room'),
    {},
  );

  const form = {
    step: 3,
    category: 'room',
    deal: 'long_rent',
    region: 'moskva',
    organizationId: '',
    locality: 'Москва',
    address: 'Москва, Лесная улица, 9',
    longitude: '',
    latitude: '',
    attributes: {},
    title: '',
    price: '',
    terms,
  };
  assert.deepEqual(
    saveListingForm.parse({ version: 1, form }).form.terms,
    terms,
  );
  assert.equal(
    saveListingForm.safeParse({
      version: 1,
      form: { ...form, deal: 'short_rent' },
    }).success,
    false,
  );
  assert.equal(
    saveListingForm.safeParse({
      version: 1,
      form: { ...form, category: 'land' },
    }).success,
    true,
  );
  assert.deepEqual(
    publicRentalTerms(
      'long_rent',
      listingTermsForWrite(terms, {}, undefined),
      'room',
    ),
    {},
  );
});

test('explicit room facts have independent numbers and leave ambiguous legacy fields intact', () => {
  const room = {
    rooms_in_apartment: 3,
    rooms_for_rent: 2,
    room_area: 16.25,
    area: 55,
  };
  assert.doesNotThrow(() => validateRoomAttributes('room', room));
  assert.throws(
    () => validateRoomAttributes('apartment', room),
    /Invalid attribute/,
  );
  assert.throws(
    () => validateRoomAttributes('room', { ...room, rooms_in_apartment: 1.5 }),
    /Invalid attribute/,
  );
  assert.throws(
    () => validateRoomAttributes('room', { ...room, rooms_for_rent: 4 }),
    /exceed rooms in apartment/,
  );
  assert.throws(
    () => validateManualRoomArea('room', { ...room, area: 12 }),
    /exceeds total area/,
  );
  assert.doesNotThrow(() =>
    validateManualRoomArea('room', { ...room, area: 12 }, { area: 12 }),
  );
  assert.throws(
    () => validateOfferedRoomCount(room.rooms_for_rent, 'sale'),
    /apply to long-term/,
  );
  assert.doesNotThrow(() =>
    validateOfferedRoomCount(room.rooms_for_rent, 'sale', room.rooms_for_rent),
  );
  assert.deepEqual(publicRoomAttributes(room, 'room', 'long_rent'), room);
  assert.deepEqual(publicRoomAttributes(room, 'room', 'sale'), {
    rooms_in_apartment: 3,
    room_area: 16.25,
    area: 55,
  });
  const legacy = { rooms: 2, area: 18, room_details: '[{"area":12}]' };
  assert.deepEqual(publicRoomAttributes(legacy, 'room', 'long_rent'), legacy);
});

test('offered rooms survive publication and edits with their own layouts and total', () => {
  const rows = [
    { area: 17, layout: 'isolated' },
    { area: 14, layout: 'passage' },
  ];
  const sale = {
    area: 72,
    room_area: 31,
    rooms_in_apartment: 3,
    room_details: JSON.stringify(rows),
  };
  const rent = { ...sale, rooms_for_rent: 2 };
  const defs = Object.entries(rent).map(([code, value]) => ({
    code,
    kind: typeof value === 'number' ? ('number' as const) : ('string' as const),
    options: [],
    required: false,
  }));
  for (const [deal, values] of [
    ['sale', sale],
    ['long_rent', rent],
  ] as const) {
    validateAttributes(defs, values, true, 'room');
    requireManualAttributes(deal, 'room', values, undefined, defs);
    assert.deepEqual(publicRoomAttributes(values, 'room', deal), values);
    assert.equal(listingCardTitle('room', values), '2 комнаты, 31 м²');
    assert.equal(listingFieldRule(deal, 'room', 'room_details').primary, true);

    const edited = {
      ...values,
      room_area: 31.25,
      room_details: JSON.stringify([{ ...rows[0], area: 17.25 }, rows[1]]),
    };
    validateAttributes(defs, edited, true, 'room');
    requireManualAttributes(deal, 'room', edited, values, defs);
    assert.deepEqual(publicRoomAttributes(edited, 'room', deal), edited);
    assert.equal(listingCardTitle('room', edited), '2 комнаты, 31,25 м²');
    assert.throws(
      () =>
        requireManualAttributes(
          deal,
          'room',
          { ...edited, room_area: 31 },
          edited,
          defs,
        ),
      BadRequestException,
    );
  }
  for (const invalid of [
    { room_area: 14 },
    { rooms_for_rent: 1 },
    { rooms_in_apartment: 1 },
    { area: 30 },
    { room_details: JSON.stringify([rows[0], { area: 14 }]) },
    { room_details: JSON.stringify([rows[0], { layout: 'passage' }]) },
  ]) {
    const values = { ...rent, ...invalid };
    assert.throws(
      () => validateAttributes(defs, values, true, 'room'),
      BadRequestException,
    );
    assert.throws(
      () =>
        requireManualAttributes('long_rent', 'room', values, undefined, defs),
      BadRequestException,
    );
  }
  const daily = cleanListingAttributes('short_rent', 'room', rent);
  assert.deepEqual(daily, sale);
  requireManualAttributes('short_rent', 'room', daily, rent, defs);
  assert.deepEqual(cleanListingAttributes('long_rent', 'room', sale), rent);
  assert.deepEqual(cleanListingAttributes('long_rent', 'room', daily), rent);
  const single = {
    ...sale,
    room_area: 17,
    room_details: '[{"layout":"isolated"}]',
  };
  for (const deal of ['sale', 'long_rent', 'short_rent']) {
    validateAttributes(defs, single, true, 'room');
    requireManualAttributes(deal, 'room', single, undefined, defs);
    assert.equal(listingCardTitle('room', single), 'Комната, 17 м²');
  }
  // Older rental offers could specify a count without a breakdown.
  const legacy = { ...rent, room_details: '' };
  validateAttributes(defs, legacy, true, 'room');
  requireManualAttributes('long_rent', 'room', legacy, legacy, defs);
});

test('public sale terms expose only a recognized sale type and preserve older terms', () => {
  const ownershipPeriod = 'Более 5 лет';
  for (const saleType of ['direct', 'alternative']) {
    const terms = fields.terms.parse({ saleType, ownershipPeriod });
    const saved = listingTermsForWrite(undefined, terms, undefined);
    assert.deepEqual(publicSaleTerms(saved), { saleType, ownershipPeriod });
  }

  const previous = fields.terms.parse({
    saleType: 'legacy',
    ownershipPeriod,
  });
  const saved = listingTermsForWrite(previous, previous, undefined);
  assert.equal(saved.saleType, 'legacy');
  assert.deepEqual(publicSaleTerms(saved), { ownershipPeriod });
  assert.deepEqual(publicSaleTerms({ ownershipPeriod }), { ownershipPeriod });
  assert.deepEqual(publicSaleTerms({ saleType: true }), {});
});

function publicListingSchema() {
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
  return schema;
}

test('rental OpenAPI includes payer and metered charges without assuming a default', () => {
  const terms = publicListingSchema().properties?.rentalTerms;
  assert.ok(terms && 'properties' in terms);
  const payer = terms.properties?.commissionPayer;
  assert.ok(payer && 'enum' in payer);
  assert.deepEqual(payer.enum, ['owner', 'tenant']);
  assert.equal(payer.default, undefined);
  assert.ok(terms.properties?.utilitiesByMeter);
  assert.ok(terms.properties?.utilitiesIncluded);
});

test('public listing OpenAPI describes optional local check-in and check-out times', () => {
  const rental = publicListingSchema().properties?.rentalTerms;
  assert.ok(rental && 'properties' in rental);
  for (const key of ['checkInTime', 'checkOutTime']) {
    const time: SchemaObject | ReferenceObject | undefined =
      rental.properties?.[key];
    assert.ok(time && 'pattern' in time && time.pattern);
    assert.equal(time.type, 'string');
    assert.match('23:59', new RegExp(time.pattern));
    assert.doesNotMatch('24:00', new RegExp(time.pattern));
    assert.ok(!rental.required?.includes(key));
  }
});

test('public listing OpenAPI documents an optional sale type without a default', () => {
  const schema = publicListingSchema();
  const saleTerms = schema.properties?.saleTerms;
  assert.ok(saleTerms && 'properties' in saleTerms);
  assert.deepEqual(saleTerms.properties?.saleType, {
    type: 'string',
    enum: ['direct', 'alternative'],
  });
  assert.ok(!saleTerms.required?.includes('saleType'));
});

test('public listing media exposes only known photo scenes, never private processing data', async () => {
  const media = publicListingSchema().properties?.media;
  assert.ok(media && 'items' in media);
  const item = media.items;
  assert.ok(item && 'properties' in item);
  const scene = item.properties?.scene;
  assert.ok(scene && 'enum' in scene);
  assert.deepEqual(scene.enum, photoScenes);
  assert.ok(!item.required?.includes('scene'));

  const small = { width: 640, height: 480, mime: 'image/webp' };
  const rows = [
    { kind: 'photo', scene: 'kitchen' },
    { kind: 'photo', scene: null },
    { kind: 'photo', scene: 'untrusted text' },
    { kind: 'floor_plan', scene: 'room' },
  ].map((asset, index) => ({
    ...asset,
    id: String(index),
    scene_status: 'done',
    variants: { small: { ...small, key: 'private-key' } },
  }));
  const service = Object.assign(Object.create(Media.prototype) as object, {
    db: {
      rows: async (query: string) => {
        assert.match(query, /\bscene\b/);
        assert.match(query, /listing_id=\$1 AND state='ready'/);
        return rows;
      },
    },
    delivery: { url: (id: string, name: string) => `/v1/media/${id}/${name}` },
  }) as unknown as Media;
  const photos = await service.publicAssets({} as never, 'listing');
  assert.deepEqual(photos[0], {
    id: '0',
    kind: 'photo',
    scene: 'kitchen',
    variants: { small: { ...small, url: '/v1/media/0/small' } },
  });
  assert.equal(photos.length, rows.length);
  for (const asset of photos.slice(1)) assert.ok(!('scene' in asset));
});
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AuthController,
  AuthService,
  registerSchema,
} from './modules/auth/auth';
import { VerificationDelivery } from './modules/auth/delivery';
import {
  AdminPasswordResetController,
  AdminPasswordResetService,
  adminPasswordResetInput,
} from './modules/auth/admin-password-reset';
import { storeVerificationChallenge } from './modules/auth/verification-challenge';
import { PhoneOtpService } from './modules/auth/phone-otp';
import { PhoneSignInService } from './modules/auth/phone-sign-in';
import { EmailSignInService } from './modules/auth/email-sign-in';
import { sessionAcceptanceSchema } from './modules/auth/registration-acceptance';
import { Audit } from './modules/audit/audit';
import { Organizations } from './modules/organizations/organizations';
import { ProfessionalPlatform } from './modules/professional/platform';
import { Test } from '@nestjs/testing';
import { Logger, ServiceUnavailableException } from '@nestjs/common';

test('organization offboarding does not depend on current user eligibility', async () => {
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const ownerId = '22222222-2222-4222-8222-222222222222';
  const memberId = '33333333-3333-4333-8333-333333333333';
  const writes: Array<{ text: string; values: unknown[] }> = [];
  const audits: Array<{
    sql: unknown;
    actor: string;
    action: string;
    type: string;
    id: string;
    data: unknown;
  }> = [];
  let membershipExists = true;
  let partnerClientsActive = true;
  const sql = {
    query: async (text: string, values: unknown[] = []) => {
      writes.push({ text, values });
      if (text.startsWith('UPDATE partner_clients SET active=false')) {
        assert.match(text, /organization_id=\$1/);
        assert.match(text, /created_by=\$2/);
        assert.match(text, /AND active/);
        assert.match(text, /RETURNING id/);
        if (!partnerClientsActive) return { rows: [] };
        partnerClientsActive = false;
        return {
          rows: [
            { id: '44444444-4444-4444-8444-444444444444' },
            { id: '55555555-5555-4555-8555-555555555555' },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const db = {
    pool: {},
    transaction: async <T>(work: (client: typeof sql) => Promise<T>) =>
      work(sql),
    rows: async (text: string) => {
      if (text.includes('SELECT kind FROM organizations'))
        return [{ kind: 'agency' }];
      if (
        text.includes('SELECT role FROM memberships WHERE organization_id') &&
        text.includes('AND active FOR SHARE')
      )
        return [{ role: 'owner' }];
      if (text.startsWith('SELECT role'))
        return membershipExists ? [{ role: 'member' }] : [];
      if (text.includes('SELECT id FROM users')) return [];
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  const organizations = new Organizations(
    db as unknown as Database,
    {
      record: async (
        auditSql: unknown,
        auditActor: string,
        action: string,
        type: string,
        id: string,
        data: unknown,
      ) =>
        audits.push({
          sql: auditSql,
          actor: auditActor,
          action,
          type,
          id,
          data,
        }),
    } as unknown as Audit,
    {} as never,
  );
  const actor = {
    id: ownerId,
    role: 'agency' as const,
    email_verified_at: 'verified',
    phone_verified_at: 'verified',
    session_id: 'owner-session',
  };

  assert.deepEqual(
    await organizations.setMember(actor, organizationId, {
      userId: memberId,
      role: 'member',
      active: false,
    }),
    { userId: memberId, role: 'member', active: false },
  );
  assert.ok(
    writes.some(
      ({ text, values }) =>
        text.startsWith('UPDATE memberships SET active=false') &&
        values[0] === organizationId &&
        values[1] === memberId,
    ),
  );
  assert.equal(
    writes.some(({ text }) => text.startsWith('INSERT INTO memberships')),
    false,
  );
  const cancelledDrafts = writes.find(({ text }) =>
    text.startsWith('UPDATE listing_active_edits e'),
  );
  assert.ok(cancelledDrafts);
  assert.match(
    cancelledDrafts.text,
    /l.id=e.listing_id AND l.organization_id=\$1/,
  );
  assert.match(cancelledDrafts.text, /e.actor_id=\$2 AND e.state='draft'/);
  assert.deepEqual(cancelledDrafts.values, [organizationId, memberId]);
  assert.ok(
    writes.some(
      ({ text, values }) =>
        text.startsWith('UPDATE partner_clients SET active=false') &&
        values[0] === organizationId &&
        values[1] === memberId,
    ),
  );
  const partnerAudits = audits.filter(
    ({ action }) => action === 'partner.client.revoked',
  );
  assert.deepEqual(
    partnerAudits,
    [
      '44444444-4444-4444-8444-444444444444',
      '55555555-5555-4555-8555-555555555555',
    ].map((id) => ({
      sql,
      actor: ownerId,
      action: 'partner.client.revoked',
      type: 'partner_client',
      id,
      data: {
        reason: 'membership_offboarded',
        organizationId,
        userId: memberId,
      },
    })),
  );
  await organizations.setMember(actor, organizationId, {
    userId: memberId,
    role: 'member',
    active: false,
  });
  assert.deepEqual(
    audits.filter(({ action }) => action === 'partner.client.revoked'),
    partnerAudits,
  );
  await assert.rejects(
    organizations.setMember(actor, organizationId, {
      userId: memberId,
      role: 'member',
      active: true,
    }),
    /Verified user required/,
  );
  membershipExists = false;
  const writesBeforeMissingMember = writes.length;
  await assert.rejects(
    organizations.setMember(actor, organizationId, {
      userId: memberId,
      role: 'member',
      active: false,
    }),
    /Membership required/,
  );
  assert.equal(writes.length, writesBeforeMissingMember + 1);
});

test('organization admin downgrade permanently revokes partner clients', async () => {
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const ownerId = '22222222-2222-4222-8222-222222222222';
  const adminId = '33333333-3333-4333-8333-333333333333';
  const writes: string[] = [];
  const audits: Array<{ action: string; data: unknown }> = [];
  const sql = {
    query: async (text: string) => {
      writes.push(text);
      if (text.startsWith('UPDATE partner_clients SET active=false'))
        return { rows: [{ id: '44444444-4444-4444-8444-444444444444' }] };
      return { rows: [] };
    },
  };
  const db = {
    pool: {},
    transaction: async <T>(work: (client: typeof sql) => Promise<T>) =>
      work(sql),
    rows: async (text: string) => {
      if (text.includes('SELECT kind FROM organizations'))
        return [{ kind: 'agency' }];
      if (text.includes('AND active FOR SHARE')) return [{ role: 'owner' }];
      if (
        text.startsWith('SELECT role,active FROM memberships') ||
        text.startsWith('SELECT role FROM memberships')
      )
        return [{ role: 'admin', active: true }];
      if (text.includes('SELECT id FROM users')) return [{ id: adminId }];
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  const organizations = new Organizations(
    db as unknown as Database,
    {
      record: async (
        _sql: unknown,
        _actor: string,
        action: string,
        _type: string,
        _id: string,
        data: unknown,
      ) => audits.push({ action, data }),
    } as unknown as Audit,
    {} as never,
  );

  await organizations.setMember(
    {
      id: ownerId,
      role: 'agency',
      email_verified_at: 'verified',
      phone_verified_at: 'verified',
      session_id: 'owner-session',
    },
    organizationId,
    { userId: adminId, role: 'member', active: true },
  );
  assert.ok(
    writes.some((text) =>
      text.startsWith('UPDATE partner_clients SET active=false'),
    ),
  );
  assert.ok(
    audits.some(
      ({ action, data }) =>
        action === 'partner.client.revoked' &&
        JSON.stringify(data).includes('membership_privilege_removed'),
    ),
  );
});

test('locked organization permission acquires organization before membership', async () => {
  const queries: string[] = [];
  const db = {
    pool: {},
    rows: async (text: string) => {
      queries.push(text);
      if (text.includes('FROM organizations')) return [{ kind: 'agency' }];
      if (text.includes('FROM memberships')) return [{ role: 'owner' }];
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  const organizations = new Organizations(
    db as unknown as Database,
    {} as Audit,
    {} as never,
  );

  assert.deepEqual(
    await organizations.permission(
      {
        id: '22222222-2222-4222-8222-222222222222',
        role: 'agency',
        email_verified_at: 'verified',
        phone_verified_at: 'verified',
        session_id: 'owner-session',
      },
      '11111111-1111-4111-8111-111111111111',
      true,
      {} as never,
    ),
    { kind: 'agency', role: 'owner' },
  );
  assert.equal(queries.length, 2);
  assert.match(queries[0]!, /FROM organizations/);
  assert.match(queries[0]!, /FOR SHARE/);
  assert.match(queries[1]!, /FROM memberships/);
  assert.match(queries[1]!, /FOR SHARE/);
});

test('autocommit organization permission keeps authorization in one statement', async () => {
  const queries: string[] = [];
  const pool = {};
  const db = {
    pool,
    rows: async (text: string) => {
      queries.push(text);
      if (text.includes('JOIN memberships'))
        return [{ kind: 'agency', role: 'owner' }];
      throw new Error('Authorization was split across autocommit statements');
    },
  };
  const organizations = new Organizations(
    db as unknown as Database,
    {} as Audit,
    {} as never,
  );

  await organizations.permission(
    {
      id: '22222222-2222-4222-8222-222222222222',
      role: 'agency',
      email_verified_at: 'verified',
      phone_verified_at: 'verified',
      session_id: 'owner-session',
    },
    '11111111-1111-4111-8111-111111111111',
    true,
  );
  assert.equal(queries.length, 1);
});

test('partner authentication locks creator then organization and membership before client', async () => {
  const queries: string[] = [];
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const creatorId = '22222222-2222-4222-8222-222222222222';
  const clientId = '33333333-3333-4333-8333-333333333333';
  const sql = { query: async () => ({ rows: [] }) };
  const db = {
    transaction: async <T>(work: (client: typeof sql) => Promise<T>) =>
      work(sql),
    rows: async (text: string) => {
      queries.push(text);
      if (text.includes('FROM partner_clients WHERE token_digest'))
        return [
          {
            id: clientId,
            organization_id: organizationId,
            created_by: creatorId,
          },
        ];
      if (text.includes('FROM users WHERE id=')) return [{ id: creatorId }];
      if (text.includes('FROM organizations')) return [{ id: organizationId }];
      if (text.includes('FROM memberships')) return [{ role: 'admin' }];
      if (text.includes('FROM partner_clients k JOIN users u'))
        return [
          {
            id: clientId,
            organization_id: organizationId,
            scopes: ['listings:read'],
            requests_per_minute: 10,
            created_by: creatorId,
          },
        ];
      if (text.includes('clock_timestamp()')) return [{ valid: true }];
      if (text.includes('INSERT INTO partner_client_usage'))
        return [{ count: 1 }];
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  const platform = new ProfessionalPlatform(
    db as unknown as Database,
    {} as Organizations,
    {} as Audit,
    {} as never,
    {} as never,
  );

  assert.equal(
    (
      await platform.partner(
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'listings:read',
      )
    ).id,
    clientId,
  );
  assert.match(queries[0]!, /FROM partner_clients WHERE token_digest/);
  assert.doesNotMatch(queries[0]!, /FOR UPDATE/);
  assert.match(queries[1]!, /FROM users/);
  assert.match(queries[1]!, /FOR SHARE/);
  assert.match(queries[2]!, /FROM organizations/);
  assert.match(queries[2]!, /FOR SHARE/);
  assert.match(queries[3]!, /FROM memberships/);
  assert.match(queries[3]!, /FOR SHARE/);
  assert.match(queries[4]!, /FROM partner_clients k JOIN users u/);
  assert.match(queries[4]!, /FOR UPDATE OF k/);
});

test('partner authentication rejects expiry after client lock before usage', async () => {
  const queries: string[] = [];
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const creatorId = '22222222-2222-4222-8222-222222222222';
  const clientId = '33333333-3333-4333-8333-333333333333';
  const sql = { query: async () => ({ rows: [] }) };
  const db = {
    transaction: async <T>(work: (client: typeof sql) => Promise<T>) =>
      work(sql),
    rows: async (text: string) => {
      queries.push(text);
      if (text.includes('FROM partner_clients WHERE token_digest'))
        return [
          {
            id: clientId,
            organization_id: organizationId,
            created_by: creatorId,
          },
        ];
      if (text.includes('FROM users WHERE id=')) return [{ id: creatorId }];
      if (text.includes('FROM organizations')) return [{ id: organizationId }];
      if (text.includes('FROM memberships')) return [{ role: 'admin' }];
      if (text.includes('FROM partner_clients k JOIN users u'))
        return [
          {
            id: clientId,
            organization_id: organizationId,
            scopes: ['listings:read'],
            requests_per_minute: 10,
            created_by: creatorId,
          },
        ];
      if (text.includes('clock_timestamp()')) return [{ valid: false }];
      if (text.includes('INSERT INTO partner_client_usage'))
        return [{ count: 1 }];
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  const platform = new ProfessionalPlatform(
    db as unknown as Database,
    {} as Organizations,
    {} as Audit,
    {} as never,
    {} as never,
  );

  await assert.rejects(
    platform.partner(
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'listings:read',
    ),
    /Partner scope required/,
  );
  assert.equal(
    queries.some((query) => query.includes('INSERT INTO partner_client_usage')),
    false,
  );
  assert.match(queries[0]!, /FROM partner_clients WHERE token_digest/);
  assert.doesNotMatch(queries[0]!, /FOR UPDATE/);
  assert.match(queries[1]!, /FROM users/);
  assert.match(queries[1]!, /FOR SHARE/);
  assert.match(queries[2]!, /FROM organizations/);
  assert.match(queries[2]!, /FOR SHARE/);
  assert.match(queries[3]!, /FROM memberships/);
  assert.match(queries[3]!, /FOR SHARE/);
  assert.match(queries[4]!, /FROM partner_clients k JOIN users u/);
  assert.match(queries[4]!, /FOR UPDATE OF k/);
});

test('partner revocation authorizes organization before locking client', async () => {
  const events: string[] = [];
  const organizationId = '11111111-1111-4111-8111-111111111111';
  const clientId = '33333333-3333-4333-8333-333333333333';
  const sql = { query: async () => ({ rows: [] }) };
  const db = {
    transaction: async <T>(work: (client: typeof sql) => Promise<T>) =>
      work(sql),
    rows: async (text: string) => {
      if (text.includes('FROM partner_clients')) {
        events.push(
          text.includes('FOR UPDATE') ? 'client-lock' : 'client-read',
        );
        return [{ organization_id: organizationId, active: true }];
      }
      throw new Error(`Unexpected query: ${text}`);
    },
  };
  const platform = new ProfessionalPlatform(
    db as unknown as Database,
    {
      permission: async () => {
        events.push('permission');
        return { kind: 'agency', role: 'owner' };
      },
    } as unknown as Organizations,
    { record: async () => {} } as unknown as Audit,
    {} as never,
    {} as never,
  );

  await platform.revoke(
    {
      id: '22222222-2222-4222-8222-222222222222',
      role: 'agency',
      email_verified_at: 'verified',
      phone_verified_at: 'verified',
      session_id: 'owner-session',
    },
    clientId,
    false,
    organizationId,
  );
  assert.deepEqual(events, ['client-read', 'permission', 'client-lock']);
});

test('password reset HTTP acceptance is identical for known and unknown accounts during delivery outage', async () => {
  const knownEmail = 'known-reset@example.test';
  const db = {
    rows: async (_sql: string, values: string[]) =>
      values[0] === knownEmail
        ? [{ id: 'fixture-user', email: knownEmail }]
        : [],
    transaction: async (work: (sql: unknown) => Promise<void>) =>
      work({ query: async () => ({ rows: [] }) }),
  };
  const module = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      AuthService,
      { provide: PhoneOtpService, useValue: {} },
      { provide: PhoneSignInService, useValue: {} },
      { provide: EmailSignInService, useValue: {} },
      { provide: Database, useValue: db },
      { provide: Audit, useValue: { record: async () => {} } },
      {
        provide: VerificationDelivery,
        useValue: {
          send: async () => {
            throw new ServiceUnavailableException('private provider detail');
          },
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    const responses = await Promise.all(
      [knownEmail, 'unknown-reset@example.test'].map(async (email) => {
        const response = await fetch(`${base}/v1/auth/password-reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        return { status: response.status, body: await response.json() };
      }),
    );
    assert.deepEqual(responses[0], responses[1]);
    assert.deepEqual(responses[0], { status: 201, body: { accepted: true } });
  } finally {
    await app.close();
  }
});

test('admin password reset accepts only card preconditions and rejects a switched admin before any work', async () => {
  assert.equal(
    Reflect.getMetadata('admin', AdminPasswordResetController),
    true,
  );
  const expectedActorId = '11111111-1111-4111-8111-111111111111';
  const input = { expectedActorId, expectedEmail: 'example@example.test' };
  assert.deepEqual(adminPasswordResetInput.parse(input), input);
  for (const extra of ['email', 'destination', 'token', 'password', 'role']) {
    assert.equal(
      adminPasswordResetInput.safeParse({ ...input, [extra]: 'unexpected' })
        .success,
      false,
    );
  }
  for (const invalid of [
    {},
    { expectedActorId },
    { ...input, expectedEmail: 'invalid' },
  ])
    assert.equal(adminPasswordResetInput.safeParse(invalid).success, false);
  const service = new AdminPasswordResetService({} as Database, {} as Audit, {
    send: async () => assert.fail('Unexpected delivery'),
  });
  await assert.rejects(
    service.request(
      { id: '22222222-2222-4222-8222-222222222222' } as Actor,
      '33333333-3333-4333-8333-333333333333',
      input,
    ),
    ConflictException,
  );
});

test('reset challenge persists only a digest with a 15-minute lifetime', async () => {
  const calls: unknown[][] = [];
  const sql = {
    query: async (_query: string, values: unknown[]) => {
      calls.push(values);
    },
  } as unknown as import('./modules/database/database').Sql;
  const secret = 'fixture-link-secret';
  const email = 'recipient@example.test';
  await storeVerificationChallenge(sql, 'recipient', 'reset', email, secret);
  assert.deepEqual(calls, [
    ['recipient', 'reset'],
    ['recipient', 'reset', hash(secret), email, '15 minutes'],
  ]);
});

test('reset failures emit only a fixed sanitized event and successful or unknown requests retain acceptance', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events: unknown[][] = [];
  t.mock.method(Logger.prototype, 'warn', (...args: unknown[]) => {
    events.push(args);
  });
  const messages: { destination: string; purpose: string; token: string }[] =
    [];
  let fails = true;
  const email = 'sensitive-reset@example.test';
  const auth = new AuthService(
    {
      rows: async (_sql: string, values: string[]) =>
        values[0] === email ? [{ id: 'private-user', email }] : [],
      transaction: async (work: (sql: unknown) => Promise<void>) =>
        work({ query: async () => ({ rows: [] }) }),
    } as unknown as Database,
    { record: async () => {} } as unknown as Audit,
    {
      send: async (message) => {
        messages.push(message);
        if (fails) throw new Error(`${email} ${message.token} gateway-secret`);
      },
    },
  );
  for (const destination of [email, 'unknown@example.test', email]) {
    const pending = auth.request({ email: destination }, 'reset');
    // Drain challenge transaction microtasks before advancing the response timer.
    await new Promise<void>((resolve) => setImmediate(resolve));
    t.mock.timers.tick(5100);
    assert.deepEqual(await pending, { accepted: true });
    fails = false;
  }
  assert.equal(messages.length, 2);
  assert.equal(messages[1]!.destination, email);
  assert.equal(messages[1]!.purpose, 'reset');
  assert.match(messages[1]!.token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(events, [['auth.password_reset.delivery_failed']]);
});

test('valid unknown reset requests wait for the gateway timeout envelope but invalid requests fail immediately', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const auth = new AuthService(
    { rows: async () => [] } as unknown as Database,
    {} as Audit,
    { send: async () => {} },
  );
  await assert.rejects(
    auth.request({ email: 'invalid' }, 'reset'),
    BadRequestException,
  );
  let completed = false;
  const pending = auth
    .request({ email: 'unknown@example.test' }, 'reset')
    .then((value) => {
      completed = true;
      return value;
    });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(completed, false);
  t.mock.timers.tick(5000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(completed, false);
  t.mock.timers.tick(100);
  assert.deepEqual(await pending, { accepted: true });
});
test('Migration cleanup preserves primary failures and discards unsafe pooled connections', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'raui-migrate-unit-'));
  try {
    for (const mode of [
      'rollback',
      'unlock-after-error',
      'unlock-after-success',
    ]) {
      const primary = new Error('primary fixture failure');
      const cleanup = new Error('cleanup fixture failure');
      let discarded: boolean | undefined;
      const client = {
        query: async (statement: string) => {
          if (
            statement.startsWith('CREATE TABLE') &&
            mode !== 'unlock-after-success'
          )
            throw primary;
          if (statement === 'ROLLBACK' && mode === 'rollback') throw cleanup;
          if (statement.includes('pg_advisory_unlock') && mode !== 'rollback')
            throw cleanup;
          return { rows: [] };
        },
        release: (destroy: boolean) => {
          discarded = destroy;
        },
      };
      const pool = { connect: async () => client } as unknown as Pool;
      await assert.rejects(
        migrate(pool, directory),
        (error) =>
          error === (mode === 'unlock-after-success' ? cleanup : primary),
      );
      assert.equal(discarded, true, mode);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('Migration 059 accepts only the known historic CRLF checksum without rewriting the ledger', async (t) => {
  const name = '059_registration_document_acceptances.sql';
  const historical =
    '05859766b63fbf5ac33d9cf6441b37900b3e4db15b4d6a76b259622aa7e02680';
  const body = await readFile(join('migrations', name), 'utf8');
  assert.equal(hash(body.replace(/\n/g, '\r\n')), historical);

  const fixtures = [
    {
      title: 'known historic ledger and canonical file',
      name,
      body,
      valid: true,
    },
    { title: 'modified file', name, body: body + '-- changed\n', valid: false },
    {
      title: 'another migration name',
      name: '060_other.sql',
      body,
      valid: false,
    },
    {
      title: 'unknown stored checksum',
      name,
      body,
      checksum: hash('other'),
      valid: false,
    },
  ];
  for (const fixture of fixtures) {
    await t.test(fixture.title, async () => {
      const directory = await mkdtemp(join(tmpdir(), 'raui-migration-059-'));
      try {
        await writeFile(join(directory, fixture.name), fixture.body);
        const statements: string[] = [];
        const pool = {
          connect: async () => ({
            query: async (statement: string, values?: string[]) => {
              statements.push(statement);
              if (statement.startsWith('SELECT checksum')) {
                assert.deepEqual(values, [fixture.name]);
                return { rows: [{ checksum: fixture.checksum ?? historical }] };
              }
              return { rows: [] };
            },
            release: () => {},
          }),
        } as unknown as Pool;
        if (fixture.valid) await migrate(pool, directory);
        else
          await assert.rejects(migrate(pool, directory), {
            message: `Migration checksum changed: ${fixture.name}`,
          });
        assert.equal(
          statements.filter((statement) => statement === 'BEGIN').length,
          1,
        );
        assert.equal(
          statements.some((statement) =>
            /^(INSERT INTO|UPDATE|DELETE FROM) schema_migrations\b/.test(
              statement,
            ),
          ),
          false,
        );
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
  }
});
test('owner quota OpenAPI distinguishes owner capacity from nonowner null fields', () => {
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: {
      '/v1/account/publication-quota': { get: { responses: {} } },
      '/v1/admin/moderation/{id}/decision': { post: { responses: {} } },
    },
  };
  enrichOpenApi(document);
  const read = document.paths['/v1/account/publication-quota']!.get!;
  const response = read.responses!['200'];
  assert.ok(response && 'content' in response);
  const schema = response.content!['application/json']!.schema;
  assert.ok(schema && 'oneOf' in schema);
  assert.equal(schema.oneOf!.length, 2);
  for (const item of schema.oneOf!) {
    assert.ok('properties' in item);
    assert.equal(item.additionalProperties, false);
    assert.deepEqual(item.required, [
      'applies',
      'limit',
      'publishedObjects',
      'remaining',
      'monthly',
    ]);
  }
  assert.deepEqual(read.security, [{ bearer: [] }, { cookie: [] }]);
  const decision = document.paths['/v1/admin/moderation/{id}/decision']!.post!;
  const conflict = decision.responses!['409'];
  assert.ok(conflict && 'content' in conflict);
  assert.match(
    JSON.stringify(conflict.content),
    /OWNER_PUBLICATION_QUOTA_EXCEEDED/,
  );
});

test('organization membership OpenAPI documents irreversible partner revocation', () => {
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: {
      '/v1/organizations/{id}/members': { patch: { responses: {} } },
    },
  };
  enrichOpenApi(document);
  const operation = document.paths['/v1/organizations/{id}/members']!.patch!;
  assert.match(operation.description!, /permanently revokes/i);
  assert.match(operation.description!, /reactivation does not restore/i);
});

test('OpenAPI documents the listing history window and order', () => {
  const path = '/v1/listings/{id}/history';
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: { [path]: { get: { responses: {} } } },
  };
  enrichOpenApi(document);
  assert.match(
    document.paths[path]!.get!.description ?? '',
    /200 most recent.*ascending event ID order/,
  );
});
test('personal stats OpenAPI documents a complete UTC series with new inquiries', () => {
  const path = '/v1/listings/personal-stats';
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
  assert.ok(schema.required?.includes('leads'));
  assert.ok(schema.required?.includes('daily'));
  const daily = schema.properties?.daily;
  assert.ok(daily && 'items' in daily);
  assert.equal(daily.minItems, 14);
  assert.equal(daily.maxItems, 14);
  assert.ok(daily.items && 'properties' in daily.items);
  assert.deepEqual(daily.items.required, [
    'date',
    'views',
    'reveals',
    'leads',
    'publishedListings',
  ]);
  assert.ok(
    daily.items.properties?.date && 'format' in daily.items.properties.date,
  );
  assert.equal(daily.items.properties.date.format, 'date');
  assert.match(response.description, /UTC.*oldest to newest/);
});
test('OpenAPI enrichment preserves path metadata and query parameters on repeated calls', () => {
  const query = {
    in: 'query' as const,
    name: 'fixture',
    schema: { type: 'string' as const },
  };
  const pathParameter = {
    in: 'path' as const,
    name: 'id',
    required: true,
    schema: { type: 'string' as const },
  };
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: {
      '/v1/organizations': {
        parameters: [pathParameter],
        servers: [{ url: 'https://example.test' }],
        post: {
          responses: {},
          parameters: [
            query,
            {
              in: 'header',
              name: 'Idempotency-Key',
              schema: { type: 'string' },
            },
          ],
        },
      },
      '/v1/commerce/webhook': { post: { responses: {}, parameters: [query] } },
      '/v1/search/sitemap': { get: { responses: {}, parameters: [query] } },
    },
  };
  enrichOpenApi(document);
  enrichOpenApi(document);
  assert.deepEqual(document.paths['/v1/organizations']!.parameters, [
    pathParameter,
  ]);
  assert.deepEqual(document.paths['/v1/organizations']!.servers, [
    { url: 'https://example.test' },
  ]);
  for (const path of ['/v1/organizations', '/v1/commerce/webhook']) {
    const parameters = document.paths[path]!.post!.parameters!;
    assert.equal(parameters.length, 2);
    assert.deepEqual(parameters[0], query);
  }
  const sitemapParameters =
    document.paths['/v1/search/sitemap']!.get!.parameters!;
  assert.equal(sitemapParameters.length, 4);
  assert.deepEqual(
    sitemapParameters.find(
      (parameter) => 'name' in parameter && parameter.name === 'limit',
    ),
    {
      in: 'query',
      name: 'limit',
      required: false,
      description:
        'Maximum results for an HTML catalog page. XML partitions keep the default size.',
      schema: { type: 'integer', minimum: 1, maximum: 49999, default: 49999 },
    },
  );
  assert.ok(
    sitemapParameters.some(
      (parameter) => 'name' in parameter && parameter.name === 'scope',
    ),
  );
});

test('registration approval contract is scoped, strict and requires retry keys', () => {
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: {
      '/v1/admin/registration-approvals/{id}/decision': {
        post: { responses: {} },
      },
      '/v1/auth/register': { post: { responses: {} } },
      '/v1/auth/me': { get: { responses: {} } },
      '/v1/admin/users/{id}/permissions': { patch: { responses: {} } },
    },
  };
  enrichOpenApi(document);
  const decision =
    document.paths['/v1/admin/registration-approvals/{id}/decision']!.post!;
  assert.ok(
    decision.parameters?.some(
      (p) => 'name' in p && p.name === 'Idempotency-Key' && p.required,
    ),
  );
  const serialized = JSON.stringify(decision.requestBody);
  assert.ok(serialized.includes('"additionalProperties":false'));
  assert.ok(serialized.includes('"approve"'));
  assert.ok(serialized.includes('"reason"'));
  assert.ok(
    JSON.stringify(document.paths['/v1/auth/me']!.get!.responses).includes(
      'registration_approval_state',
    ),
  );
  assert.ok(
    JSON.stringify(
      document.paths['/v1/auth/register']!.post!.responses,
    ).includes('verificationDelivery'),
  );
  assert.ok(
    JSON.stringify(
      document.paths['/v1/admin/users/{id}/permissions']!.patch!.requestBody,
    ).includes('registration.decide'),
  );
});
test('adaptive hashes use independent salts and reject incorrect passwords', async () => {
  const first = await passwordHash('a-strong-password'),
    second = await passwordHash('a-strong-password');
  assert.notEqual(first, second);
  assert.ok(await passwordMatches('a-strong-password', first));
  assert.equal(await passwordMatches('incorrect', first), false);
});
test('listing lifecycle blocks publication bypass, terminal changes and incompatible deal outcomes', () => {
  assertTransition('draft', 'processing', 'sale');
  assertTransition('published', 'sold', 'sale');
  assert.throws(
    () => assertTransition('draft', 'published', 'sale'),
    ConflictException,
  );
  assert.throws(
    () => assertTransition('sold', 'draft', 'sale'),
    ConflictException,
  );
  assert.throws(
    () => assertTransition('published', 'rented', 'sale'),
    BadRequestException,
  );
});
test('configurable attributes reject unknown fields, enforce types, enums and publication requirements', () => {
  const definitions = [
    { code: 'area', kind: 'number' as const, required: true, options: [] },
    {
      code: 'renovation',
      kind: 'enum' as const,
      required: false,
      options: ['new'],
    },
  ];
  validateAttributes(definitions, {}, false);
  validateAttributes(definitions, { area: 50, renovation: 'new' }, true);
  for (const values of [
    {},
    { area: -1 },
    { area: '50' },
    { area: 50, extra: true },
    { area: 50, renovation: 'unknown' },
  ])
    assert.throws(
      () => validateAttributes(definitions, values, true),
      BadRequestException,
    );
});
test('optional third and fourth metro stations accept only positive integer route times', () => {
  const definitions = [
    { code: 'metro', kind: 'string', required: false, options: [] },
    { code: 'additional_metro', kind: 'string', required: false, options: [] },
    ...['metro_3', 'metro_4'].flatMap(
      (code): Parameters<typeof validateAttributes>[0] => [
        { code, kind: 'string', required: false, options: [] },
        {
          code: `${code}_walk_minutes`,
          kind: 'number',
          required: false,
          options: [],
        },
        {
          code: `${code}_transit_minutes`,
          kind: 'number',
          required: false,
          options: [],
        },
      ],
    ),
  ] satisfies Parameters<typeof validateAttributes>[0];
  const legacy = { metro: 'Тверская', additional_metro: 'Пушкинская' };
  validateAttributes(definitions, legacy, true, 'apartment');
  validateAttributes(
    definitions,
    {
      ...legacy,
      metro_3: 'Чеховская',
      metro_3_walk_minutes: 7,
      metro_4: 'Маяковская',
      metro_4_transit_minutes: 13,
    },
    true,
    'apartment',
  );
  for (const { code, kind } of definitions) {
    if (kind !== 'number') continue;
    for (const value of [0, -1, 0.5, '7', Number.MAX_SAFE_INTEGER + 1])
      assert.throws(
        () => validateAttributes(definitions, { [code]: value }),
        new RegExp(`Invalid attribute: ${code}`),
      );
  }
});

test('individual room details validate area and layout without requiring them in legacy offers', () => {
  const definitions = [
    { code: 'area', kind: 'number' as const, required: true, options: [] },
    { code: 'rooms', kind: 'number' as const, required: false, options: [] },
    {
      code: 'room_details',
      kind: 'string' as const,
      required: false,
      options: [],
    },
  ];
  const flat = { area: 48, rooms: 2 };
  for (const category of [
    'apartment',
    'secondary',
    'house',
    'townhouse',
    'aparthotel',
    'new_build',
  ]) {
    const values = {
      ...flat,
      room_details: '[{"area":18},{"layout":"passage"}]',
    };
    validateAttributes(definitions, values, true, category);
    requireManualAttributes('sale', category, values);
    assert.throws(
      () =>
        validateAttributes(
          definitions,
          { ...values, rooms: 1 },
          true,
          category,
        ),
      /Invalid attribute: room_details/,
    );
  }
  validateAttributes(definitions, flat, true, 'apartment');
  validateAttributes(
    definitions,
    {
      ...flat,
      room_details:
        '[{"area":18,"layout":"isolated"},{"area":12.5,"layout":"passage"}]',
    },
    true,
    'apartment',
  );
  for (const room_details of [
    'not JSON',
    '[{"area":-3}]',
    '[{"layout":"unknown"}]',
    '[{"area":45},{"area":15}]',
    '[{"area":12},{"area":9},{"area":8}]',
  ])
    assert.throws(
      () =>
        validateAttributes(
          definitions,
          { ...flat, room_details },
          true,
          'apartment',
        ),
      /Invalid attribute: room_details/,
    );
});

test('required text must contain content when publishing, while zero and false count as values', () => {
  const definitions = [
    { code: 'details', kind: 'string' as const, required: true, options: [] },
    {
      code: 'kitchen_area',
      kind: 'number' as const,
      required: true,
      options: [],
    },
    { code: 'balcony', kind: 'boolean' as const, required: true, options: [] },
  ];
  const values = { kitchen_area: 0, balcony: false };
  validateAttributes(definitions, { ...values, details: '  ' });
  for (const details of ['', ' \t\n '])
    assert.throws(
      () => validateAttributes(definitions, { ...values, details }, true),
      /Required attribute: details/,
    );
  validateAttributes(definitions, { ...values, details: 'Description' }, true);
});
test('flat and room addresses stay public-safe on create, reuse, patch and active edit', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const actor: Actor = {
    id,
    role: 'owner',
    session_id: id,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  };
  const property = {
    id,
    version: 1,
    category_code: 'apartment',
    created_by: id,
    organization_id: null,
    building_id: null,
    floor_id: null,
    address_id: 'existing',
    attributes: {},
  };
  const house = {
    formatted: 'Квартал 7, дом 8/2, корп. 3',
    locality: 'Москва',
    regionCode: 'moscow',
    longitude: 37.6,
    latitude: 55.7,
  };
  const stored = { ...house, district: 'район, кв. №8' };
  let confirmed: typeof house = stored;
  let confirmations = 0;
  const service = Object.assign(Object.create(Properties.prototype) as object, {
    access: async () => property,
    quotas: { assertCanCreate: async () => undefined },
    catalog: { definitions: async () => [] },
    db: {
      transaction: async (operation: (sql: object) => unknown) => operation({}),
      rows: async () => [],
    },
    geo: {
      read: async () => stored,
      create: async () =>
        assert.fail('Unit must not be written into a public address'),
      confirmPublishedEditAddress: async () => {
        confirmations++;
        return confirmed;
      },
    },
  }) as unknown as Properties;
  const sql = {} as Pool;
  const error = /без номера квартиры или комнаты/;
  for (const address of [
    { ...house, formatted: 'Лесная, д. 8кв.17' },
    { ...house, locality: 'Москва, комн. №7' },
    { ...house, formatted: 'Лесная, 8, кв-17' },
    { ...house, locality: 'Москва, квартира — 17' },
    { ...house, district: 'комн. - 8' },
    stored,
  ]) {
    for (const category of [
      'apartment',
      'new_build',
      'secondary',
      'aparthotel',
      'room',
    ]) {
      await assert.rejects(
        service.createWithSql(
          actor,
          { category, address, attributes: {} },
          sql,
        ),
        error,
      );
    }
    await assert.rejects(
      service.patch(actor, id, { version: 1, address }),
      error,
    );
    await assert.rejects(
      service.resolveActiveEditAddress(sql, property, address),
      error,
    );
  }
  const listings = Object.assign(Object.create(Listings.prototype) as object, {
    quotas: { assertCanCreate: async () => undefined },
    properties: service,
    idem: {
      run: async (
        _actor: Actor,
        _name: string,
        _key: unknown,
        _input: unknown,
        operation: (sql: Pool) => unknown,
      ) => operation(sql),
    },
  }) as unknown as Listings;
  await assert.rejects(
    listings.create(
      actor,
      { propertyId: id, dealType: 'long_rent' },
      undefined,
    ),
    error,
  );
  await assert.rejects(service.complete(property, sql), error);
  await assert.rejects(
    service.resolveActiveEditAddress(sql, property, {
      ...house,
      formatted: 'Лесная, дом 9',
    }),
    error,
  );
  await service.checkListingAddress(property, sql, house);
  // Reselecting the same house without a district can replace an unsafe
  // district only after confirmation, without erasing a valid one.
  await assert.rejects(
    service.resolveActiveEditAddress(sql, property, house),
    error,
  );
  confirmed = house;
  assert.deepEqual(
    await service.resolveActiveEditAddress(sql, property, house),
    house,
  );
  const beforeReselect = confirmations;
  assert.deepEqual(
    await service.resolveActiveEditAddress(sql, property, house, house),
    house,
  );
  stored.district = 'Тверской';
  assert.equal(
    await service.resolveActiveEditAddress(sql, property, house),
    undefined,
  );
  assert.equal(confirmations, beforeReselect);
  stored.district = 'район, кв. №8';
  await service.checkListingAddress(
    {
      ...property,
      category_code: 'commercial',
      attributes: { commercial_property_type: 'Производство' },
    },
    sql,
  );
});

test('a seller can change characteristics but cannot move an announced property', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const actor: Actor = {
    id,
    role: 'owner',
    session_id: id,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  };
  const property = {
    id,
    version: 1,
    category_code: 'house',
    address_id: 'existing-address',
    attributes: { area: 50 },
  };
  let savedAddress: unknown;
  const service = Object.assign(Object.create(Properties.prototype) as object, {
    access: async () => property,
    catalog: {
      definitions: async () => [
        { code: 'area', kind: 'number', required: true, options: [] },
      ],
    },
    audit: { history: async () => {}, record: async () => {} },
    db: {
      transaction: async (operation: (sql: object) => unknown) =>
        operation({ query: async () => {} }),
      rows: async (statement: string, params: unknown[]) => {
        if (statement.startsWith('SELECT')) return [{ id, status: 'draft' }];
        savedAddress = params[2];
        return [{ ...property, attributes: JSON.parse(String(params[1])) }];
      },
    },
  }) as unknown as Properties;
  await assert.rejects(
    service.patch(actor, id, {
      version: 1,
      address: {
        formatted: 'Другой адрес',
        locality: 'Москва',
        longitude: 37.6,
        latitude: 55.7,
      },
    }),
    ForbiddenException,
  );
  assert.equal(savedAddress, undefined);
  const updated = await service.patch(actor, id, {
    version: 1,
    attributes: { area: 55 },
  });
  assert.equal(savedAddress, property.address_id);
  assert.deepEqual(updated.attributes, { area: 55 });
});

const apartmentBalconyDefinitions = [
  { code: 'area', kind: 'number', required: true, options: [] },
  { code: 'balcony', kind: 'boolean', required: false, options: [] },
  { code: 'loggia', kind: 'boolean', required: false, options: [] },
  { code: 'balcony_count', kind: 'number', required: false, options: [] },
  { code: 'loggia_count', kind: 'number', required: false, options: [] },
] satisfies Parameters<typeof validateAttributes>[0];

test('balcony and loggia counts accept zero and reject inexact numbers', () => {
  validateAttributes(apartmentBalconyDefinitions, { area: 48, balcony: true });
  validateAttributes(apartmentBalconyDefinitions, {
    area: 48,
    balcony_count: 0,
    loggia_count: 2,
  });
  for (const code of ['balcony_count', 'loggia_count']) {
    for (const value of [-1, 0.5, '2', Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(
        () =>
          validateAttributes(apartmentBalconyDefinitions, { [code]: value }),
        new RegExp(`Invalid attribute: ${code}`),
      );
    }
  }
});

test('creating and editing a draft keeps legacy balcony presence and clears derived flags with their counts', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const actor: Actor = {
    id,
    role: 'owner',
    session_id: id,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  };
  const property = {
    id,
    version: 1,
    category_code: 'apartment',
    address_id: 'existing-address',
    attributes: { area: 48, loggia: true } as Record<string, unknown>,
  };
  const service = Object.assign(Object.create(Properties.prototype) as object, {
    access: async () => property,
    catalog: { definitions: async () => apartmentBalconyDefinitions },
    geo: { create: async () => property.address_id },
    audit: { history: async () => {}, record: async () => {} },
    db: {
      transaction: async (operation: (sql: object) => unknown) =>
        operation({ query: async () => {} }),
      rows: async (statement: string, params: unknown[]) => {
        if (statement.startsWith('SELECT')) return [{ id, status: 'draft' }];
        const creating = statement.startsWith('INSERT');
        property.attributes = JSON.parse(String(params[creating ? 7 : 1]));
        if (!creating) property.version++;
        return [property];
      },
    },
  }) as unknown as Properties;

  await service.createWithSql(
    actor,
    {
      category: property.category_code,
      attributes: { area: 48, balcony_count: 0, loggia: true },
      address: {
        formatted: 'Москва, Тестовая улица, 9',
        locality: 'Москва',
        longitude: 37.6,
        latitude: 55.7,
      },
    },
    {} as Parameters<Properties['createWithSql']>[2],
  );
  assert.deepEqual(property.attributes, {
    area: 48,
    balcony_count: 0,
    balcony: false,
    loggia: true,
  });
  await service.patch(actor, id, {
    version: property.version,
    attributes: { area: 48, balcony_count: 2, loggia: true },
  });
  assert.deepEqual(property.attributes, {
    area: 48,
    balcony_count: 2,
    balcony: true,
    loggia: true,
  });
  await service.patch(actor, id, {
    version: property.version,
    attributes: { area: 48, balcony: true, loggia_count: 0, loggia: true },
  });
  assert.deepEqual(property.attributes, {
    area: 48,
    loggia_count: 0,
    loggia: false,
  });
  await service.patch(actor, id, {
    version: property.version,
    attributes: { area: 48, loggia: false },
  });
  assert.deepEqual(property.attributes, { area: 48 });
});

test('published balcony changes normalize the staged draft before moderation', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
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
    deal_type: 'sale',
    seller_id: id,
    status: 'published',
    terms: {},
  };
  const property = {
    version: 1,
    category_code: 'new_build',
    attributes: { area: 48 },
  };
  const initialRevision = {
    id: '22222222-2222-4222-8222-222222222222',
    actor_id: id,
    state: 'draft',
    listing_version: 3,
    property_version: 1,
  };
  let revision:
    (typeof initialRevision & { fields: unknown; version: number }) | undefined;
  const service = Object.assign(Object.create(Listings.prototype) as object, {
    activeEditListing: async () => ({ listing, property }),
    openActiveEdit: async () => revision,
    idem: {
      run: async (
        _actor: Actor,
        _scope: string,
        _key: string,
        _input: unknown,
        operation: (sql: object) => unknown,
      ) => operation({}),
    },
    db: {
      rows: async (statement: string, params: unknown[]) => {
        const fieldsIndex = statement.startsWith('INSERT') ? 4 : 1;
        revision = {
          ...initialRevision,
          version: (revision?.version ?? 0) + 1,
          fields: JSON.parse(String(params[fieldsIndex])),
        };
        return [revision];
      },
    },
  }) as unknown as Listings;
  const input = {
    version: listing.version,
    propertyVersion: property.version,
    mode: 'draft',
  };

  await assert.rejects(
    service.saveActiveEdit(
      actor,
      id,
      { ...input, attributes: { loggia_count: -1 } },
      'invalid-count',
    ),
    /Invalid attribute: loggia_count/,
  );
  assert.equal(revision, undefined);

  const first = await service.saveActiveEdit(
    actor,
    id,
    {
      ...input,
      attributes: { area: 48, balcony_count: 0, loggia_count: 2 },
    },
    'set-counts',
  );
  assert.deepEqual(first.revision?.fields.attributes, {
    area: 48,
    balcony_count: 0,
    balcony: false,
    loggia_count: 2,
    loggia: true,
  });
  const cleared = await service.saveActiveEdit(
    actor,
    id,
    {
      ...input,
      revision: { id: first.revision?.id, version: first.revision?.version },
      attributes: { area: 48, balcony: false, loggia: true, loggia_count: 2 },
    },
    'clear-count',
  );
  assert.deepEqual(cleared.revision?.fields.attributes, {
    area: 48,
    loggia_count: 2,
    loggia: true,
  });
  assert.deepEqual(property.attributes, { area: 48 });
});

test('a published rental can stage a duration change without changing its current terms', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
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
    deal_type: 'long_rent',
    seller_id: id,
    status: 'published',
    terms: { longRentDuration: 'year_or_longer', prepayment: '1 месяц' },
  };
  const property = { version: 1, category_code: 'apartment', attributes: {} };
  const service = Object.assign(Object.create(Listings.prototype) as object, {
    activeEditListing: async () => ({ listing, property }),
    openActiveEdit: async () => undefined,
    idem: {
      run: async (
        _actor: Actor,
        _scope: string,
        _key: string,
        _input: unknown,
        operation: (sql: object) => unknown,
      ) => operation({}),
    },
    db: {
      rows: async (_statement: string, params: unknown[]) => [
        {
          id: '22222222-2222-4222-8222-222222222222',
          state: 'draft',
          version: 1,
          fields: JSON.parse(String(params[4])),
        },
      ],
    },
  }) as unknown as Listings;
  const draft = { version: 3, propertyVersion: 1, mode: 'draft' };
  const terms = { longRentDuration: 'several_months', prepayment: '1 месяц' };
  const saved = await service.saveActiveEdit(
    actor,
    id,
    { ...draft, terms },
    'valid',
  );
  assert.deepEqual(saved.revision?.fields.terms, terms);
  assert.equal(listing.terms.longRentDuration, 'year_or_longer');
  await assert.rejects(
    service.saveActiveEdit(
      actor,
      id,
      { ...draft, terms, dealType: 'short_rent' },
      'invalid',
    ),
    /Rental duration applies to long-term rentals/,
  );
});

test('a new-build sale can stage a contract without changing public fields, while a rental cannot', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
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
    deal_type: 'sale',
    seller_id: id,
    status: 'published',
    terms: { saleType: 'direct' },
  };
  const property = {
    version: 1,
    category_code: 'new_build',
    attributes: { area: 48, new_build_sale_contract: 'participation' },
  };
  const service = Object.assign(Object.create(Listings.prototype) as object, {
    activeEditListing: async () => ({ listing, property }),
    openActiveEdit: async () => undefined,
    idem: {
      run: async (
        _actor: Actor,
        _scope: string,
        _key: string,
        _input: unknown,
        operation: (sql: object) => unknown,
      ) => operation({}),
    },
    db: {
      rows: async (_statement: string, params: unknown[]) => [
        {
          id: '22222222-2222-4222-8222-222222222222',
          state: 'draft',
          version: 1,
          fields: JSON.parse(String(params[4])),
        },
      ],
    },
  }) as unknown as Listings;
  const draft = { version: 3, propertyVersion: 1, mode: 'draft' };
  const attributes = { area: 48, new_build_sale_contract: 'assignment' };
  const saved = await service.saveActiveEdit(
    actor,
    id,
    { ...draft, attributes },
    'valid',
  );
  assert.deepEqual(saved.revision?.fields.attributes, attributes);
  assert.equal(property.attributes.new_build_sale_contract, 'participation');
  assert.equal(listing.terms.saleType, 'direct');
  await assert.rejects(
    service.saveActiveEdit(
      actor,
      id,
      { ...draft, attributes, dealType: 'long_rent' },
      'invalid',
    ),
    /Вид договора можно указать только при продаже новостройки/,
  );
  await assert.rejects(
    service.saveActiveEdit(
      actor,
      id,
      { ...draft, dealType: 'long_rent' },
      'inherited',
    ),
    /Вид договора можно указать только при продаже новостройки/,
  );
  await assert.rejects(
    service.saveActiveEdit(
      actor,
      id,
      { ...draft, attributes: { area: 48 }, dealType: 'long_rent' },
      'cleared',
    ),
    /Выберите доступный для этого объекта тип сделки/,
  );
  // An existing rental entered before the new categorisation remains editable.
  listing.deal_type = 'long_rent';
  const legacy = await service.saveActiveEdit(
    actor,
    id,
    { ...draft, attributes: { area: 48 } },
    'legacy',
  );
  assert.deepEqual(legacy.revision?.fields.attributes, { area: 48 });
  assert.ok(validNewBuildSaleContract('sale', 'new_build', 'investment'));
  assert.ok(validNewBuildSaleContract('long_rent', 'new_build', undefined));
  assert.equal(
    validNewBuildSaleContract('sale', 'secondary', 'assignment'),
    false,
  );
  assert.equal(validNewBuildSaleContract('sale', 'new_build', 'direct'), false);
});

test('required kitchen area may be zero but cannot exceed the total area', () => {
  const definitions = ['area', 'kitchen_area'].map((code) => ({
    code,
    kind: 'number' as const,
    required: true,
    options: [],
  }));
  validateAttributes(definitions, { area: 30, kitchen_area: 0 }, true);
  for (const values of [
    { area: 30 },
    { area: 30, kitchen_area: -1 },
    { area: 30, kitchen_area: 31 },
  ])
    assert.throws(
      () => validateAttributes(definitions, values, true),
      BadRequestException,
    );
});
test('property attributes reject a floor higher than the building', () => {
  const definitions = ['floor', 'floors'].map((code) => ({
    code,
    kind: 'number' as const,
    required: false,
    options: [],
  }));
  validateAttributes(definitions, { floor: 5 });
  validateAttributes(definitions, { floor: 5, floors: 5 }, true);
  assert.throws(
    () => validateAttributes(definitions, { floor: 8, floors: 5 }),
    BadRequestException,
  );
});
test('commercial land retains optional legacy building attributes without applying their cross-field rules', () => {
  const definitions = ['area', 'kitchen_area', 'floor', 'floors'].map(
    (code) => ({
      code,
      kind: 'number' as const,
      required: false,
      options: [],
    }),
  );
  const subtype = {
    code: 'commercial_property_type',
    kind: 'enum' as const,
    required: true,
    options: ['Коммерческая земля', 'Склад'],
  };
  const values = { area: 5, kitchen_area: 8, floor: 7, floors: 3 };
  validateAttributes(
    [...definitions, subtype],
    {
      ...values,
      commercial_property_type: 'Коммерческая земля',
    },
    true,
    'commercial',
  );
  assert.throws(
    () =>
      validateAttributes(
        [...definitions, subtype],
        {
          ...values,
          commercial_property_type: 'Склад',
        },
        true,
        'commercial',
      ),
    /Floor exceeds building floor count/,
  );
});
test('publication validates stored title, description and price before checking media', async () => {
  let photoChecks = 0;
  let property = { category_code: 'apartment', attributes: {} };
  const service: Listings = Object.assign(Object.create(Listings.prototype), {
    properties: { access: async () => property, complete: async () => {} },
    media: {
      ready: async () => {
        photoChecks++;
      },
    },
  });
  const listing = {
    id: 'listing',
    property_id: 'property',
    title: 'Fixture listing',
    description: 'A valid test description',
    price: '5000000',
    deal_type: 'sale',
  } as Parameters<Listings['validate']>[1];
  const sql = {
    query: async () => ({ rows: [{ missing: false }] }),
  } as unknown as Parameters<Listings['validate']>[0];
  const actor = {} as Actor;
  await assert.rejects(
    () => service.validate(sql, { ...listing, description: '   ' }, actor),
    /Description must contain/,
  );
  await assert.rejects(
    () => service.validate(sql, { ...listing, title: '  x  ' }, actor),
    /Title and price required/,
  );
  await assert.rejects(
    () => service.validate(sql, { ...listing, price: 'NaN' }, actor),
    /Title and price required/,
  );
  assert.equal(photoChecks, 0);
  await service.validate(sql, listing, actor);
  assert.equal(photoChecks, 1);
  property = {
    category_code: 'new_build',
    attributes: { new_build_sale_contract: 'assignment' },
  };
  await assert.rejects(
    () => service.validate(sql, { ...listing, deal_type: 'long_rent' }, actor),
    /Вид договора можно указать только при продаже новостройки/,
  );
  await service.validate(sql, listing, actor);
  assert.equal(photoChecks, 2);
});
test('photo deletion cancels queued or leased work and fences late writes on editable listings', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const actor: Actor = {
    id,
    role: 'owner',
    session_id: id,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  };
  let status = 'published';
  let state = 'queued';
  const deleted: string[] = [];
  const calls: string[] = [];
  const deferred: string[][] = [];
  const service = Object.assign(Object.create(Media.prototype) as object, {
    access: { get: async () => ({ id, status, version: 1 }) },
    db: {
      rows: async (query: string, params: string[]) => {
        if (query.startsWith('SELECT')) return [{ listing_id: id }];
        assert.match(
          query,
          /DELETE FROM media WHERE id=\$1 AND listing_id=\$2 RETURNING/,
        );
        assert.deepEqual(params, [id, id]);
        calls.push('remove');
        return [
          {
            id,
            state,
            kind: 'photo',
            listing_id: id,
            feed_photo_position: null,
            original_key: 'original-photo',
            variants: {},
          },
        ];
      },
      transaction: async (operation: (sql: object) => unknown) =>
        operation({
          query: async (query: string, params: unknown[]) => {
            if (query.startsWith('DELETE FROM media_jobs')) {
              assert.equal(
                query,
                'DELETE FROM media_jobs WHERE media_id=$1 RETURNING attempts',
              );
              assert.deepEqual(params, [id]);
              calls.push('cancel');
            } else if (
              query.includes('INSERT INTO professional_photo_cleanup')
            ) {
              assert.match(query, /interval '15 minutes'/);
              assert.equal(params[0], id);
              deferred.push(params[1] as string[]);
              calls.push('defer');
            } else if (
              query.startsWith('UPDATE listings SET version=version+1')
            )
              calls.push('version');
            else assert.fail(query);
            return { rowCount: 1 };
          },
        }),
    },
    audit: { history: async () => {} },
    storage: { delete: async (key: string) => deleted.push(key) },
  }) as unknown as Media;
  await assert.rejects(service.removeImage(actor, id), /editable/);
  assert.deepEqual(calls, []);
  status = 'draft';
  for (state of ['queued', 'processing']) {
    assert.deepEqual(await service.removeImage(actor, id), { ok: true });
    assert.deepEqual(calls.splice(0), ['cancel', 'remove', 'version', 'defer']);
    const keys = deferred.shift()!;
    assert.ok(keys.includes('original-photo'));
    assert.equal(keys.length, 9);
    assert.ok(
      keys.slice(1).every((key) => key.startsWith('processed/' + id + '/')),
    );
    assert.deepEqual(deleted, []);
  }
});
// Add an essential 90-degree rotation to the synthetic fixture's four ipco
// properties and update its item reference and mdat position demarcated by iloc.
function portraitHeif(source: Buffer) {
  const b = Buffer.from(source);
  const im = b.indexOf('ipma'),
    end = im - 4 + b.readUInt32BE(im - 4);
  const off = b.indexOf('iloc') + 16;
  b.writeUInt32BE(b.readUInt32BE(off) + 10, off);
  for (const key of ['meta', 'iprp', 'ipco', 'ipma']) {
    const position = b.indexOf(key) - 4;
    b.writeUInt32BE(
      b.readUInt32BE(position) + (key === 'ipma' ? 1 : key === 'ipco' ? 9 : 10),
      position,
    );
  }
  b[im + 14] = 5;
  return Buffer.concat([
    b.subarray(0, im - 4),
    Buffer.from('0000000969726f7401', 'hex'),
    b.subarray(im - 4, end),
    Buffer.from([0x85]),
    b.subarray(end),
  ]);
}
test('HEIC and HEIF are listing-only inputs, converted once with orientation and no metadata', async () => {
  const image = await readFile('src/test-helpers/listing-photo.heic');
  const body = {
    filename: 'iPhone.HEIC',
    mime: 'image/heic',
    base64: image.toString('base64'),
  };
  const original = {
    ...body,
    listingId: 'b038a000-4522-4954-b142-4781100b7ad2',
  };
  assert.ok(listingUploadSchema.safeParse(original).success);
  assert.ok(activeEditUploadSchema.safeParse(body).success);
  assert.ok(!uploadSchema.safeParse(original).success);
  for (const [bytes, filename, width, height] of [
    [image, body.filename, 480, 320],
    [portraitHeif(image), 'portrait.heif', 320, 480],
  ] as const) {
    const { jpeg, offTopic } = await convertListingHeif(bytes, filename);
    const metadata = await validateImage(jpeg, 'image/jpeg', 'photo.jpg');
    assert.equal(offTopic, false);
    assert.deepEqual([metadata.width, metadata.height], [width, height]);
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.orientation, undefined);
  }
});
test('HEIC refuses damaged, oversized and disguised uploads', async () => {
  const image = await readFile('src/test-helpers/listing-photo.heic');
  const huge = Buffer.from(image);
  huge.writeUInt32BE(500000, huge.indexOf('ispe') + 8);
  const avif = Buffer.from(image);
  avif.write('avif', 8);
  for (const bytes of [
    image.subarray(0, 200),
    Buffer.from('not an image'),
    Buffer.alloc(10 * 1024 * 1024 + 1),
    huge,
    avif,
  ]) {
    await assert.rejects(
      convertListingHeif(bytes, 'iPhone.heic'),
      (error: unknown) =>
        error instanceof BadRequestException &&
        (error.getResponse() as { code: string }).code ===
          'HEIC_CONVERSION_FAILED',
    );
  }
  await assert.rejects(
    convertListingHeif(image, 'bad.jpg'),
    BadRequestException,
  );
});
test('images require genuine content, matching extensions and bounded input', async () => {
  const image = await sharp({
    create: { width: 10, height: 20, channels: 3, background: '#fff' },
  })
    .png()
    .toBuffer();
  assert.equal(
    (await validateImage(image, 'image/png', 'photo.png')).height,
    20,
  );
  await assert.rejects(
    validateImage(image, 'image/jpeg', 'photo.jpg'),
    BadRequestException,
  );
  await assert.rejects(
    validateImage(Buffer.from('<svg/>'), 'image/png', 'file.png'),
    BadRequestException,
  );
  await assert.rejects(
    validateImage(image, 'image/png', 'photo.webp'),
    BadRequestException,
  );
  await assert.rejects(
    validateImage(Buffer.alloc(10 * 1024 * 1024 + 1), 'image/png', 'photo.png'),
    BadRequestException,
  );
});
test('listing uploads store a smaller oriented source and reuse the exact same file', async () => {
  const listingId = '11111111-1111-4111-8111-111111111111';
  const actor: Actor = {
    id: listingId,
    role: 'owner',
    session_id: listingId,
    email_verified_at: 'now',
    phone_verified_at: 'now',
  };
  const source = await sharp({
    create: { width: 3000, height: 1800, channels: 3, background: '#336699' },
  })
    .jpeg({ quality: 100 })
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const stored: { key: string; bytes: Buffer; mime: string }[] = [];
  let photo: { id: string; state: string; fingerprint: unknown } | undefined;
  const reservations = new Map<string, string[]>();
  const releases: string[] = [];
  const deletes: string[] = [];
  let inTransaction = false;
  let loseCommitResponse = false;
  const service = new Media(
    {
      pool: {
        async query(query: string, values: [string, string[]]) {
          assert.equal(inTransaction, false);
          const [id, keys] = values;
          if (query.startsWith('INSERT INTO professional_photo_cleanup')) {
            assert.deepEqual(keys, [
              `originals/${id}.jpeg`,
              `originals/${id}.webp`,
            ]);
            reservations.set(id, keys);
            return { rows: [{ deadline: 'lease' }] };
          }
          assert.match(query, /^DELETE FROM professional_photo_cleanup/);
          releases.push(id);
          reservations.delete(id);
          return { rowCount: 1 };
        },
      },
      rows: async (query: string, values: unknown[]) => {
        if (query.startsWith('SELECT count(*)'))
          return [{ count: photo ? '21' : '0' }];
        if (query.startsWith('INSERT INTO media(')) {
          photo = {
            id: String(values[0]),
            state: 'queued',
            fingerprint: values[6],
          };
          return [photo];
        }
        assert.equal(values[0], listingId);
        assert.equal(values[1], 'photo');
        return photo?.fingerprint === values[2] ? [photo] : [];
      },
    } as never,
    {
      get: async () => ({ id: listingId, status: 'draft', version: 1 }),
    } as never,
    {
      put: async (key: string, bytes: Buffer, mime: string) => {
        stored.push({ key, bytes, mime });
      },
      delete: async (key: string) => deletes.push(key),
    } as never,
    {} as never,
    { history: async () => {} } as never,
    {
      run: async (
        _actor: unknown,
        _scope: unknown,
        _key: unknown,
        _body: unknown,
        work: (sql: object) => unknown,
      ) => {
        inTransaction = true;
        try {
          const result = await work({
            async query(query: string, values: string[]) {
              if (query.startsWith('DELETE FROM professional_photo_cleanup')) {
                const [id, deadline, key] = values;
                assert.equal(deadline, 'lease');
                assert.ok(reservations.get(id!)?.includes(key!));
                return { rowCount: Number(reservations.delete(id!)) };
              }
              return {
                rows: query.includes('FROM users') ? [{ id: actor.id }] : [],
              };
            },
          });
          if (loseCommitResponse) throw new Error('commit response lost');
          return result;
        } finally {
          inTransaction = false;
        }
      },
    } as never,
  );
  const input = {
    listingId,
    filename: 'photo.jpg',
    mime: 'image/jpeg',
    base64: source.toString('base64'),
  };
  const first = await service.upload(actor, input, 'first-upload');
  assert.equal(stored.length, 1);
  const [optimized] = stored;
  assert.match(optimized!.key, /\.webp$/);
  assert.equal(optimized!.mime, 'image/webp');
  assert.ok(optimized!.bytes.length < source.length);
  const metadata = await sharp(optimized!.bytes).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.height, 2560);
  assert.equal(metadata.width, 1536);
  assert.equal(metadata.orientation, undefined);
  assert.equal(photo?.fingerprint, hash(source));
  const second = await service.upload(
    actor,
    { ...input, filename: 'renamed.jpg' },
    'second-upload',
  );
  assert.equal(second.id, first.id);
  assert.equal(second.state, first.state);
  assert.equal(stored.length, 1);
  assert.equal(releases.length, 1);
  assert.notEqual(releases[0], first.id);
  assert.equal(reservations.size, 0);

  // A committed upload may report a connection error. Replaying it must
  // never remove its original or write a second copy.
  photo = undefined;
  loseCommitResponse = true;
  await assert.rejects(
    service.upload(actor, input, 'ambiguous-upload'),
    /commit response lost/,
  );
  loseCommitResponse = false;
  assert.equal(stored.length, 2);
  assert.equal(reservations.size, 0);
  assert.deepEqual(deletes, []);
  const replay = await service.upload(actor, input, 'ambiguous-upload');
  assert.equal(stored[1]!.key, `originals/${replay.id}.webp`);
  assert.equal(stored.length, 2);
  assert.equal(reservations.size, 0);
  assert.deepEqual(deletes, []);
});
test('production refuses local verification/storage fallback', () => {
  assert.equal(
    envSchema.safeParse({
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://raui.ru',
      DATABASE_URL: 'postgresql://localhost/raui',
      REDIS_URL: 'redis://localhost',
    }).success,
    false,
  );
});
test('module boundaries prevent controllers from executing SQL and media from depending on listing workflow', async () => {
  const { readFile } = await import('node:fs/promises');
  const { glob } = await import('node:fs/promises');
  for await (const filename of glob('src/modules/**/*.ts')) {
    const modulePath = filename.replaceAll('\\', '/');
    const source = await readFile(filename, 'utf8');
    const controller = source.indexOf('@Controller(');
    if (controller >= 0) {
      const moduleEnd = source.indexOf('@Module(', controller);
      const section = source.slice(
        controller,
        moduleEnd >= 0 ? moduleEnd : undefined,
      );
      assert.doesNotMatch(section, /\.query\(|\.rows\(/, filename);
    }
    if (modulePath.includes('/media/'))
      assert.doesNotMatch(
        source,
        /from ['"]\.\.\/listings\/listings['"]/,
        filename,
      );
    if (modulePath.includes('/database/'))
      assert.doesNotMatch(
        source,
        /from ['"]\.\.\/(auth|listings|properties|media)\//,
        filename,
      );
  }
});

test('address contract accepts explicit region selection while preserving legacy input', () => {
  const address = {
    formatted: 'Москва, Тверская',
    locality: 'Москва',
    longitude: 37.6,
    latitude: 55.7,
  };
  assert.equal(addressSchema.parse(address).regionCode, undefined);
  for (const regionCode of ['moscow', 'moscow_oblast'])
    assert.equal(
      addressSchema.parse({ ...address, regionCode }).regionCode,
      regionCode,
    );
  for (const regionCode of ['', '../moscow', 'Moscow', null])
    assert.equal(
      addressSchema.safeParse({ ...address, regionCode }).success,
      false,
    );
});

test('Geo validates catalogue membership before writing an address', async () => {
  const catalogue = new RegionCatalogue(loadRegionDocuments('config/regions'));
  let writes = 0;
  const db = {
    rows: async () => {
      writes++;
      return [{ id: 'fixture' }];
    },
  } as unknown as Database;
  const geo = new Geo(db, catalogue, { lookup: async () => [] });
  const address = {
    formatted: 'Fixture address',
    locality: 'Fixture',
    longitude: 37.6,
    latitude: 55.7,
  };
  await assert.rejects(
    geo.create({} as Pool, { ...address, regionCode: 'unknown' }),
    BadRequestException,
  );
  assert.equal(writes, 0);
  for (const regionCode of ['moscow', 'moscow_oblast'])
    assert.equal(
      await geo.create({} as Pool, { ...address, regionCode }),
      'fixture',
    );
  assert.equal(await geo.create({} as Pool, address), 'fixture');
  assert.equal(writes, 3);
});

test('CSRF recovery OpenAPI requires cookie authentication and exposes only the token schema', () => {
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'fixture', version: '1' },
    paths: { '/v1/auth/csrf': { get: { responses: {} } } },
  };
  enrichOpenApi(document);
  const operation = document.paths['/v1/auth/csrf']!.get!;
  assert.deepEqual(operation.security, [{ cookie: [] }]);
  assert.ok(operation.responses['200']);
  assert.ok(operation.responses['401']);
});

test('Moderation image OpenAPI describes private binary images and restricts variants', () => {
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'Test', version: '1' },
    paths: {
      '/v1/admin/moderation/{id}/media/{mediaId}/{variant}': {
        get: { responses: {} },
      },
    },
  };
  enrichOpenApi(document);
  const operation =
    document.paths['/v1/admin/moderation/{id}/media/{mediaId}/{variant}']!.get!;
  assert.match(operation.description!, /moderation.read/);
  assert.deepEqual(operation.responses['200'], {
    description:
      'Ready image for the current pending moderation case; private, no-store',
    content: {
      'image/webp': { schema: { type: 'string', format: 'binary' } },
      'image/avif': { schema: { type: 'string', format: 'binary' } },
    },
  });
  const variant = operation.parameters!.find(
    (p) => 'name' in p && p.name === 'variant',
  );
  assert.deepEqual(variant, {
    name: 'variant',
    in: 'path',
    required: true,
    schema: { type: 'string', enum: ['thumb', 'small', 'large', 'avif'] },
  });
});

test('phone OTP OpenAPI is authenticated, strict and keeps legacy confirmation separate', () => {
  const base = '/v1/auth/verification/phone';
  const document: OpenAPIObject = {
    openapi: '3.0.0',
    info: { title: 'OTP', version: '1' },
    paths: {
      [`${base}/capabilities`]: { get: { responses: {} } },
      [`${base}/otp`]: { post: { responses: {} } },
      [`${base}/otp/confirm`]: { post: { responses: {} } },
      [`${base}/confirm`]: { post: { responses: {} } },
    },
  };
  enrichOpenApi(document);
  for (const [path, method] of [
    [`${base}/capabilities`, 'get'],
    [`${base}/otp`, 'post'],
    [`${base}/otp/confirm`, 'post'],
  ] as const) {
    const operation = document.paths[path]![method]!;
    assert.deepEqual(operation.security, [{ bearer: [] }, { cookie: [] }]);
    assert.match(operation.description!, /no-store/);
  }
  const request = document.paths[`${base}/otp`]!.post!;
  assert.ok(
    request.parameters!.some(
      (p) => 'name' in p && p.name === 'Idempotency-Key' && p.required,
    ),
  );
  assert.ok(request.responses['429']);
  assert.ok(request.responses['503']);
  const confirm = document.paths[`${base}/otp/confirm`]!.post!;
  const body = confirm.requestBody as {
    content: {
      'application/json': {
        schema: {
          additionalProperties: boolean;
          properties: Record<string, { pattern?: string }>;
        };
      };
    };
  };
  assert.equal(
    body.content['application/json'].schema.additionalProperties,
    false,
  );
  assert.equal(
    body.content['application/json'].schema.properties.code!.pattern,
    '^[0-9]{6}$',
  );
  assert.equal(
    body.content['application/json'].schema.properties.token,
    undefined,
  );
  const legacy = document.paths[`${base}/confirm`]!.post!
    .requestBody as typeof body;
  assert.equal(
    legacy.content['application/json'].schema.properties.token!.pattern,
    '^[A-Za-z0-9_-]{43}$',
  );
});

test('public registration requires an explicit supported role', () => {
  const input = {
    email: 'role@example.test',
    password: 'x'.repeat(8),
    displayName: 'Role fixture',
    acceptance,
  };
  assert.equal(registerSchema.safeParse(input).success, false);
  for (const invalid of [
    undefined,
    documentAcceptance,
    { ...acceptance, termsAccepted: false },
    { ...acceptance, privacyAcknowledged: false },
    { ...acceptance, listingRulesAccepted: false },
    { ...acceptance, termsVersion: 'old' },
    { ...acceptance, privacyVersion: 'old' },
    { ...acceptance, listingRulesVersion: 'old' },
  ]) {
    assert.equal(
      registerSchema.safeParse({ ...input, role: 'buyer', acceptance: invalid })
        .success,
      false,
    );
  }
  assert.equal(
    registerSchema.safeParse({
      ...input,
      role: 'agency',
      password: 'x'.repeat(7),
    }).success,
    false,
  );
  for (const role of ['buyer', 'owner', 'agent', 'agency', 'developer']) {
    assert.equal(registerSchema.safeParse({ ...input, role }).success, true);
  }
  for (const role of ['admin', 'moderator', 'advertiser', '', 'unknown']) {
    assert.equal(registerSchema.safeParse({ ...input, role }).success, false);
  }
});

test('signup accepts only the current version of a voluntary newsletter consent', () => {
  const input = {
    email: 'newsletter@example.test',
    password: 'valid-password',
    displayName: 'Newsletter fixture',
    role: 'buyer',
  };
  assert.equal(
    registerSchema.safeParse({ ...input, acceptance }).success,
    true,
  );
  for (const [newsletterConsentVersion, expected] of [
    ['2026-12-08', true],
    ['2026-11-29', false],
    [true, false],
  ] as const) {
    assert.equal(
      registerSchema.safeParse({
        ...input,
        acceptance: { ...acceptance, newsletterConsentVersion },
      }).success,
      expected,
    );
  }
});

test('signup accepts separate voluntary processing consent only at the current version', () => {
  const choice = '2026-12-08';
  const input = {
    email: 'processing-consent@example.test',
    password: 'valid-password',
    displayName: 'Processing consent fixture',
    role: 'buyer',
  };
  assert.equal(
    registerSchema.safeParse({ ...input, acceptance }).success,
    true,
  );
  for (const [processingConsentVersion, expected] of [
    [choice, true],
    ['2026-11-29', false],
    [true, false],
  ] as const) {
    assert.equal(
      registerSchema.safeParse({
        ...input,
        acceptance: { ...acceptance, processingConsentVersion },
      }).success,
      expected,
    );
  }
  const currentUser = {
    ...documentAcceptance,
    expectedUserId: '4c621c66-1f93-4eff-afeb-f454e492014f',
  };
  assert.equal(sessionAcceptanceSchema.safeParse(currentUser).success, true);
  assert.equal(
    sessionAcceptanceSchema.safeParse({
      ...currentUser,
      processingConsentVersion: choice,
    }).success,
    false,
  );
});

test('processing consent has account status and withdrawal routes without a grant route', () => {
  const methods = Object.values(
    Object.getOwnPropertyDescriptors(AuthController.prototype),
  )
    .map(({ value }) => value)
    .filter(
      (handler) =>
        typeof handler === 'function' &&
        Reflect.getMetadata(PATH_METADATA, handler) ===
          'profile/registration-processing-consent',
    )
    .map((handler) => Number(Reflect.getMetadata(METHOD_METADATA, handler)));
  assert.deepEqual(methods.sort(), [RequestMethod.GET, RequestMethod.DELETE]);
});

test('password recovery applies the account minimum before consuming the link', async () => {
  let staff = false;
  const updates: string[] = [];
  const auth = new AuthService(
    {
      rows: async () => [
        { id: 'link', user_id: 'account', staff_account: staff },
      ],
      transaction: async (work: (sql: unknown) => Promise<void>) =>
        work({
          query: async (query: string) => {
            updates.push(query);
          },
        }),
    } as unknown as Database,
    { record: async () => {} } as unknown as Audit,
    {} as VerificationDelivery,
  );
  const confirm = (length: number) =>
    auth.confirm(
      { token: 't'.repeat(43), password: 'x'.repeat(length) },
      'reset',
    );
  await assert.rejects(confirm(7));
  assert.equal(updates.length, 0);
  assert.deepEqual(await confirm(8), { ok: true });
  assert.ok(
    updates.some(
      (query) =>
        /^UPDATE users(?: u)? SET password_hash=\$2\b/.test(query) &&
        /WHERE (?:u\.)?id=\$1\b/.test(query),
    ),
  );
  updates.length = 0;
  staff = true;
  await assert.rejects(confirm(11), {
    message: 'Staff passwords require at least 12 characters',
  });
  assert.equal(updates.length, 0);
  assert.deepEqual(await confirm(12), { ok: true });
});
