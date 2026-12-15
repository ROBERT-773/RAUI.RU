import { beforeEach, expect, test, vi } from 'vitest';
import { api } from './client';
import { duplicateListingDraft } from './listing-inventory-actions';

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  api: vi.fn(),
}));

const request = vi.mocked(api);
const identity = {
  listingId: 'original-listing',
  accountUserId: 'author',
  draftId: 'new-draft',
};
const listing = {
  id: identity.listingId,
  seller_id: identity.accountUserId,
  property_id: 'original-property',
  organization_id: 'author-organization',
  deal_type: 'long_rent',
  title: 'Квартира рядом с парком',
  price: '65000.00',
  status: 'published',
  version: 5,
  terms: {
    deposit: 25000,
    negotiable: false,
    contactName: 'Имя из оригинала',
    contactMode: 'calls',
    contactPhone: '+70000000000',
  },
  externalMedia: { videoUrl: 'https://example.test/video' },
  media: [{ id: 'existing-photo' }],
};
const property = {
  id: listing.property_id,
  organization_id: listing.organization_id,
  category_code: 'apartment',
  attributes: { floors: 12, has_balcony: false, metro: 'Парк', photos: [] },
  address: {
    formatted: 'Москва, Тестовая улица, 4',
    locality: 'Москва',
    longitude: 37.6,
    latitude: 55.7,
    regionCode: 'moscow',
  },
};

beforeEach(() => {
  request.mockReset();
});

test('copies facts into a new account form without original publication, contacts or photos', async () => {
  const saved = { id: identity.draftId, version: 1 };
  request
    .mockResolvedValueOnce(listing)
    .mockResolvedValueOnce(property)
    .mockResolvedValueOnce(saved);

  await expect(duplicateListingDraft(identity)).resolves.toBe(saved);
  expect(request.mock.calls).toEqual([
    ['v1/listings/original-listing'],
    ['v1/properties/original-property'],
    [
      'v1/account/listing-drafts/new-draft',
      'PUT',
      {
        version: 0,
        accountUserId: 'author',
        form: {
          step: 0,
          category: 'apartment',
          deal: 'long_rent',
          region: 'moscow',
          organizationId: 'author-organization',
          locality: 'Москва',
          address: 'Москва, Тестовая улица, 4',
          longitude: '37.6',
          latitude: '55.7',
          attributes: { floors: '12', has_balcony: 'false', metro: 'Парк' },
          title: 'Квартира рядом с парком',
          price: '65000.00',
          terms: { deposit: 25000 },
        },
      },
      { requireSession: true },
    ],
  ]);
});

test.each([
  ['short_rent', { checkInTime: '15:15', checkOutTime: '00:00' }],
  ['long_rent', {}],
  ['sale', {}],
] as const)(
  'copies only valid applicable times into %s drafts',
  async (deal, expected) => {
    request
      .mockResolvedValueOnce({
        ...listing,
        deal_type: deal,
        terms: { checkInTime: '15:15', checkOutTime: '00:00' },
      })
      .mockResolvedValueOnce(property)
      .mockResolvedValueOnce({ id: identity.draftId, version: 1 });
    await duplicateListingDraft(identity);
    expect(request.mock.calls[2]?.[2]).toEqual(
      expect.objectContaining({
        form: expect.objectContaining({ terms: expected }),
      }),
    );
  },
);

test.each([
  [
    'long_rent',
    '2028-02-29',
    { vacantFrom: '2028-02-29', rentalPartnerBonusPercent: 0 },
  ],
  ['long_rent', '2027-02-29', { rentalPartnerBonusPercent: 0 }],
  ['short_rent', '2028-02-29', {}],
  ['sale', '2028-02-29', {}],
] as const)(
  'copies scoped apartment terms for %s on %s',
  async (deal, vacantFrom, expected) => {
    request
      .mockResolvedValueOnce({
        ...listing,
        deal_type: deal,
        terms: { vacantFrom, rentalPartnerBonusPercent: 0 },
      })
      .mockResolvedValueOnce(property)
      .mockResolvedValueOnce({ id: identity.draftId, version: 1 });
    await duplicateListingDraft(identity);
    expect(request.mock.calls[2]?.[2]).toEqual(
      expect.objectContaining({
        form: expect.objectContaining({ terms: expected }),
      }),
    );
  },
);

test('does not read the property or write a draft for another seller', async () => {
  request.mockResolvedValueOnce({ ...listing, seller_id: 'another-seller' });

  await expect(duplicateListingDraft(identity)).rejects.toMatchObject({
    status: 403,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test('does not write a draft when the source property belongs to another organization', async () => {
  request
    .mockResolvedValueOnce(listing)
    .mockResolvedValueOnce({ ...property, organization_id: 'another-org' });

  await expect(duplicateListingDraft(identity)).rejects.toMatchObject({
    status: 409,
  });
  expect(request).toHaveBeenCalledTimes(2);
});
