import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { PhotoScene } from '../../../lib/listing-photo-order';
import {
  detail,
  publicListingManagement,
  type Detail,
} from '../../../lib/server';
import Page, { generateMetadata } from './page';
import NotFound from './not-found';
import { listingPresentation } from './listing-seo';

vi.mock('../../../lib/server', () => ({
  detail: vi.fn(),
  publicListingManagement: vi.fn(),
  site: 'https://raui.example',
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'test-nonce' }),
}));
vi.mock('./similar-listings', () => ({ default: () => null }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const id = '00000000-0000-4000-8000-000000000001';
const canonical = 'https://raui.example/listings/' + id;
test('rent snippets use exact tenant costs and role only with sufficient data', () => {
  const data = {
    ...listing,
    dealType: 'long_rent' as const,
    price: '50000',
    sellerType: 'agent' as const,
    property: { ...listing.property, category_code: 'apartment' },
  };
  const unknown = listingPresentation(data).metadata;
  expect(unknown.description).toContain('уточните у автора');
  const exact = listingPresentation({
    ...data,
    rentalTerms: { deposit: 50000, prepayment: '1 месяц', commission: 25 },
  }).metadata;
  expect(exact.description).toContain('При заселении 112 500 ₽ без ЖКУ. Агент');
  expect(exact.description).toContain('Уточните, кто платит комиссию');
  expect(exact.openGraph?.description).toEqual(exact.description);
  expect(exact.description!.length).toBeLessThanOrEqual(160);
});
const large = {
  width: 1280,
  height: 800,
  url: 'https://storage.invalid/private',
};
const small = { width: 320, height: 200, url: '/small' };
const listing: Detail = {
  id,
  title: 'Квартира у парка',
  description: 'Тихий двор с детской площадкой.',
  price: '12800000.00',
  dealType: 'sale',
  property: {
    category_code: 'secondary',
    region_code: 'moscow',
    locality: 'Москва',
    formatted: 'Москва, Лесная улица, 4',
    longitude: 37.5,
    latitude: 55.8,
    attributes: { rooms: '2', area: '64.5', floor: 3 },
  },
  media: [
    { id: 'plan', kind: 'floor_plan', variants: { large } },
    { id: 'empty', kind: 'photo', variants: {} },
    {
      id: 'front',
      kind: 'photo',
      scene: 'kitchen',
      variants: { large, small },
    },
    { id: 'next', kind: 'photo', variants: { small } },
  ],
};

test('the visible heading formats square metres without altering addresses', () => {
  const { headline } = listingPresentation({
    ...listing,
    title: 'Квартира 59.3 м², дом 2.1',
  });
  expect(headline).toBe('Квартира 59,3 м², дом 2.1');
});

test('metadata uses only the public cover and a stable canonical with sale facts and price', async () => {
  vi.mocked(detail).mockResolvedValue(listing);
  const meta = await generateMetadata({ params: Promise.resolve({ id }) });
  expect(meta.title).toMatch(
    /Купить 2-комнатную квартиру 64,5 м², Москва.*12\s800\s000\s₽/,
  );
  expect(meta.alternates?.canonical).toBe(canonical);
  expect(meta.description).toContain('Тихий двор');
  expect(meta.openGraph).toMatchObject({
    url: canonical,
    title: meta.title,
    description: meta.description,
    images: [
      {
        url: 'https://raui.example/api/v1/media/front/large',
        width: 1280,
        height: 800,
        alt: 'Кухня, фото 1 из 2 — Квартира у парка, Москва, Лесная улица, 4',
      },
    ],
  });
  expect(JSON.stringify(meta)).not.toContain('storage.invalid');
});

test.each([
  ['commercial', { commercial_property_type: 'Офис' }, 'офис'],
  ['commercial', { commercial_property_type: 'Склад' }, 'склад'],
  [
    'commercial',
    { commercial_property_type: 'Торговая площадь' },
    'торговую площадь',
  ],
  [
    'commercial',
    { commercial_property_type: 'Коммерческая земля' },
    'коммерческую землю',
  ],
  [
    'commercial',
    { commercial_property_type: '__proto__' },
    'коммерческую недвижимость',
  ],
  ['parking', { parking_unit_type: 'box' }, 'гаражный бокс'],
  ['parking', { parking_unit_type: 'parking_space' }, 'машино-место'],
  ['house', {}, 'часть дома'],
] as const)(
  'uses the actual %s subtype in titles and previews (%j)',
  (category, attributes, noun) => {
    const { metadata, structured } = listingPresentation({
      ...listing,
      title: '',
      dealType: 'long_rent',
      ...(category === 'house' && { houseOffer: 'part' as const }),
      property: {
        ...listing.property,
        category_code: category,
        locality: 'Химки',
        formatted:
          'Московская область, городской округ Химки, улица Лесная, дом 7',
        region_code: 'moscow_oblast',
        attributes: { ...attributes, area: 35 },
      },
    });
    expect(metadata.title).toContain('Снять ' + noun + ' 35 м², Химки');
    expect(metadata.openGraph?.title).toBe(metadata.title);
    expect(metadata.twitter?.title).toBe(metadata.title);
    expect(structured.name).toBe('Снять ' + noun + ' 35 м²');
    expect(structured.offers.itemOffered.address).toMatchObject({
      addressLocality: 'Химки',
      addressRegion: 'Московская область',
      streetAddress: 'улица Лесная, дом 7',
    });
    expect(structured.url).toBe(canonical);
  },
);

test('preserves the building before the city and avoids repeating the locality', () => {
  const { metadata, structured } = listingPresentation({
    ...listing,
    property: {
      ...listing.property,
      formatted: 'ул. Лесная, 4, г. Москва, Россия',
    },
  });
  expect(metadata.title).toContain('Москва, ул. Лесная, 4');
  expect(structured.offers.itemOffered.address.streetAddress).toBe(
    'ул. Лесная, 4',
  );
});

test('known scenes share a single accessible description across preview, gallery and thumbnail', async () => {
  vi.mocked(detail).mockResolvedValue(listing);
  vi.mocked(publicListingManagement).mockResolvedValue(null);
  const meta = await generateMetadata({ params: Promise.resolve({ id }) });
  render(
    await Page({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve({}),
    }),
  );
  const cover = screen.getByRole('img', { name: /^Кухня, фото 1 из 2/ });
  const alt = cover.getAttribute('alt');
  expect(meta.openGraph?.images).toMatchObject([{ alt }]);
  expect(meta.twitter?.images).toMatchObject([{ alt }]);
  expect(cover.getAttribute('fetchpriority')).toBe('high');
  expect(
    screen.getByAltText('Миниатюра — ' + alt).getAttribute('fetchpriority'),
  ).toBe('low');
});

test.each(['constructor', '__proto__', '<script>bad</script>', null])(
  'rejects unknown API scene %s and keeps context',
  (scene) => {
    const { photos, plans } = listingPresentation({
      ...listing,
      media: [
        {
          id: 'front',
          kind: 'photo',
          scene: scene as PhotoScene | null,
          variants: { large },
        },
        {
          id: 'plan',
          kind: 'floor_plan',
          scene: 'kitchen',
          variants: { small },
        },
      ],
    });
    expect(photos[0]?.alt).toBe(
      'Фото недвижимости — Квартира у парка, Москва, Лесная улица, 4',
    );
    expect(plans[0]?.alt).toMatch(/^Планировка объекта — /);
  },
);

test('one visible and printed listing has one H1, safe JSON-LD, breadcrumbs and descriptive images', async () => {
  vi.mocked(detail).mockResolvedValue({
    ...listing,
    description: '</script><script>window.injected=true</script> & \u2028',
  });
  vi.mocked(publicListingManagement).mockResolvedValue('owner');
  const { container } = render(
    await Page({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve({ photo: 'next', definition: '{}' }),
    }),
  );
  expect(container.querySelectorAll('h1')).toHaveLength(1);
  const crumbs = screen.getByRole('navigation', { name: 'Хлебные крошки' });
  expect(
    within(crumbs).getByRole('link', { name: 'Купить квартиру в Москве' }),
  ).toBeTruthy();
  expect(crumbs.querySelector('[aria-current=page]')?.textContent).toBe(
    listing.title,
  );
  const script = container.querySelector('script[type="application/ld+json"]')!;
  expect(script.getAttribute('nonce')).toBe('test-nonce');
  expect(script.textContent).not.toContain('<');
  const item = JSON.parse(script.textContent!);
  expect(item).toMatchObject({
    '@type': 'RealEstateListing',
    url: canonical,
    image: 'https://raui.example/api/v1/media/front/large',
    offers: {
      '@type': 'Offer',
      price: 12800000,
      priceCurrency: 'RUB',
      itemOffered: {
        '@type': 'Apartment',
        numberOfRooms: 2,
        floorSize: {
          '@type': 'QuantitativeValue',
          value: 64.5,
          unitCode: 'MTK',
        },
        address: {
          '@type': 'PostalAddress',
          addressCountry: 'RU',
          addressLocality: 'Москва',
          streetAddress: 'Лесная улица, 4',
        },
      },
    },
  });
  expect(item.description).toContain('</script>');
  const images = Array.from(container.querySelectorAll('img')).filter((img) =>
    img.src.includes('/api/v1/media/'),
  );
  expect(images.length).toBeGreaterThanOrEqual(5);
  for (const img of images) expect(img.alt).toContain(listing.title);
  expect(
    screen.getByAltText(/^Фото недвижимости 2 из 2/).getAttribute('src'),
  ).toContain('/next/small');
});

test.each([
  ['short_rent', 'DAY'],
  ['long_rent', 'MON'],
] as const)(
  'uses the %s rate period and no invented images or rooms',
  (dealType, unit) => {
    const { metadata, structured } = listingPresentation({
      ...listing,
      dealType,
      media: [],
      property: {
        ...listing.property,
        category_code: 'room',
        attributes: { area: 74, room_area: 16, rooms_in_apartment: 4 },
      },
    });
    expect(structured.offers.priceSpecification?.unitCode).toBe(unit);
    expect(structured.offers.businessFunction).toContain('LeaseOut');
    expect(structured.offers.itemOffered).toMatchObject({
      '@type': 'Room',
      floorSize: { value: 16 },
    });
    expect(structured.offers.itemOffered.numberOfRooms).toBeUndefined();
    expect(metadata.openGraph?.images).toEqual([
      { url: 'https://raui.example/raui-logo-sapphire.png', alt: 'РАУИ' },
    ]);
    expect(structured.image).toBeUndefined();
  },
);

test('no fabricated accommodation facts for land or a malformed price', () => {
  const { structured, metadata } = listingPresentation({
    ...listing,
    price: '',
    description: 'Большой участок '.repeat(60),
    property: {
      ...listing.property,
      category_code: 'land',
      attributes: { area: 500, rooms: 3 },
    },
  });
  expect(metadata.description!.length).toBeLessThanOrEqual(160);
  expect(structured.offers.price).toBeUndefined();
  expect(structured.offers.itemOffered).toMatchObject({
    '@type': 'Place',
    additionalProperty: { value: 500, unitCode: 'MTK' },
  });
  expect(structured.offers.itemOffered.floorSize).toBeUndefined();
  expect(structured.offers.itemOffered.numberOfRooms).toBeUndefined();
});

test('removed listings follow the 404 path without publishing an offer', async () => {
  vi.mocked(detail).mockResolvedValue(null);
  await expect(
    generateMetadata({ params: Promise.resolve({ id }) }),
  ).rejects.toThrow(/404/);
  const { container } = render(<NotFound />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    'недоступно',
  );
  expect(
    container.querySelector('script[type="application/ld+json"]'),
  ).toBeNull();
});
