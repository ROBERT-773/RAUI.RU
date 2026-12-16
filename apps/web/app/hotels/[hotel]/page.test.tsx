import { renderToStaticMarkup } from 'react-dom/server';
import { test, vi, expect } from 'vitest';
import { catalogHref } from '../../../lib/catalog-links';
import {
  findHotel,
  hotelDataDate,
  hotelSearchBounds,
  hotels,
} from '../../../lib/hotels';
import { site } from '../../../lib/server';
import Page, { generateMetadata } from './page';
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'test-hotel' }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('../../../components/listing-location-map', () => ({
  default: () => null,
}));
const input = (hotel: string) => ({ params: Promise.resolve({ hotel }) });
test('описания уникальны во всём справочнике, даже у отелей по одному адресу', async () => {
  const descriptions = new Set<string>();
  for (const hotel of hotels) {
    const meta = await generateMetadata(input(hotel.slug));
    const text = meta.description?.trim() ?? '';
    expect(text, hotel.slug).toBeTruthy();
    const key = text.toLowerCase().replace(/\s+/g, ' ');
    expect(descriptions.has(key), hotel.slug).toBe(false);
    descriptions.add(key);
    expect(meta.openGraph?.description, hotel.slug).toBe(text);
  }
});
test('Фонтанка сообщает о карте и подборе квартир рядом с отелем', async () => {
  const hotel = findHotel(
    'azimut-saint-petersburg-a-hotel-fontanka-saint-petersburg',
  )!;
  const meta = await generateMetadata(input(hotel.slug));
  expect(meta.description).toBe(
    'A-ОТЕЛЬ Фонтанка Санкт-Петербург — Лермонтовский проспект, д. 43/1. Посмотрите отель на карте и найдите посуточные квартиры рядом.',
  );
  const html = renderToStaticMarkup(await Page(input(hotel.slug)));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const rent = [...doc.querySelectorAll('article a')].find(
    (link) => link.textContent === 'Посуточные квартиры рядом',
  );
  expect(hotel.point).toBeDefined();
  expect(rent?.getAttribute('href')).toBe(
    catalogHref({
      bounds: hotelSearchBounds(hotel.point!),
      dealType: 'short_rent',
      category: 'apartment',
    }),
  );
});
test('AZIMUT Сити сообщает о телефоне, сайте и записи в реестре', async () => {
  const hotel = findHotel(
    'azimut-saint-petersburg-azimut-hotel-saint-petersburg',
  )!;
  const meta = await generateMetadata(input(hotel.slug));
  expect(meta.description).toBe(
    'AZIMUT Сити Отель Санкт-Петербург — Лермонтовский проспект, д. 43/1. Телефон, официальный сайт и запись в реестре Росаккредитации.',
  );
  const html = renderToStaticMarkup(await Page(input(hotel.slug)));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links = [...doc.querySelectorAll('article a')].map((link) =>
    link.getAttribute('href'),
  );
  expect(hotel.register).toMatch(/^https:\/\/tourism\.fsa\.gov\.ru\//);
  expect(links).toEqual(
    expect.arrayContaining([
      'tel:' + hotel.phone,
      hotel.website,
      hotel.register,
    ]),
  );
});
test('новая ссылка ведёт на гостиницу и использует её фото либо логотип площадки', async () => {
  expect(hotels.some((h) => !!h.photo)).toBe(true);
  expect(hotels.some((h) => !h.photo)).toBe(true);
  for (const h of hotels) {
    const metadata = await generateMetadata(input(h.slug));
    const url = site + h.path;
    expect(metadata.alternates?.canonical).toBe(url);
    expect(metadata.description).not.toContain('..');
    expect(metadata.openGraph).toMatchObject({
      title: metadata.title,
      description: metadata.description,
      url,
      locale: 'ru_RU',
      type: 'website',
      images: [
        {
          url: site + (h.photo?.file ?? '/raui-logo-sapphire.png'),
          alt: h.photo ? h.name : 'РАУИ',
        },
      ],
    });
  }
});
test('у гостиниц совпадают карточка и разметка, контакты открываются по уникальным адресам', async () => {
  for (const h of hotels) {
    const html = renderToStaticMarkup(await Page(input(h.slug)));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const contact = doc.querySelector('article section')!;
    expect(contact.textContent).toContain(h.address);
    const links = [...contact.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links.length, h.slug).toBe(new Set(links).size);
    for (const href of [
      h.website,
      h.source,
      h.gallery,
      h.register,
      'tel:' + h.phone,
    ].filter(Boolean))
      expect(links.includes(href!), h.slug).toBe(true);
    expect(contact.querySelector('time')?.dateTime).toBe(hotelDataDate);
    expect(
      contact.querySelector('time')?.parentElement?.textContent?.trim(),
    ).toMatch(/\d{4}\sг\.$/);
    const schema = doc.querySelector('script[type="application/ld+json"]');
    expect(schema?.getAttribute('nonce')).toBe('test-hotel');
    const ld = JSON.parse(schema?.textContent ?? '{}');
    expect(ld).toMatchObject({
      '@type': 'LodgingBusiness',
      name: h.name,
      url: site + h.path,
      address: { streetAddress: h.address, addressLocality: h.city },
    });
    expect(ld.telephone === h.phone).toBe(true);
    expect(ld.image).toBe(h.photo ? site + h.photo.file : undefined);
    if (h.point)
      expect(ld.geo).toMatchObject({
        latitude: h.point[0],
        longitude: h.point[1],
      });
  }
});
test('неизвестный отель возвращает 404', async () => {
  await expect(generateMetadata(input('unknown-id'))).rejects.toThrow(
    'not found',
  );
  await expect(Page(input('unknown-id'))).rejects.toThrow('not found');
});
