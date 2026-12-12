// @vitest-environment node
import { describe, expect, test } from 'vitest';
import {
  searchHotels,
  nearbyHotels,
  hotelSearchBounds,
  findHotel,
  hotelCities,
  hotels,
} from './hotels';

describe('справочник гостиниц', () => {
  test('поиск учитывает написание бренда, город, адрес и опечатку', () => {
    const expected = 'azimut-kazan-azimut-hotel-kazan';
    expect(searchHotels('Казань азимут право-булачная')[0]?.slug).toBe(
      expected,
    );
    expect(searchHotels('AZIMUT Казанб Бауман')[0]?.slug).toBe(expected);
    expect(searchHotels('метрополь москва')[0]?.slug).toBe(
      'azimut-moscow-metropol-hotel-moscow',
    );
    expect(searchHotels('Казань', 'murmansk')).toEqual([]);
    expect(searchHotels('город-которого-здесь-нет')).toEqual([]);
  });

  test('точки разных городов не попадают в список ближайших гостиниц', () => {
    const close = nearbyHotels(49.11395, 55.788092);
    expect(close[0]?.hotel.slug).toBe('azimut-kazan-azimut-hotel-kazan');
    expect(close[0]?.km).toBeLessThan(0.01);
    expect(close.every((x) => x.km <= 5)).toBe(true);
    expect(nearbyHotels(0, 0)).toEqual([]);
    expect(nearbyHotels(NaN, 55)).toEqual([]);
    expect(hotelSearchBounds([55.788092, 49.11395])).toEqual([
      expect.closeTo(49.082, 2),
      expect.closeTo(55.77, 2),
      expect.closeTo(49.146, 2),
      expect.closeTo(55.806, 2),
    ]);
  });

  test('адреса уникальны, города имеют объекты, а фотографии подписаны', () => {
    expect(new Set(hotels.map((x) => x.slug)).size).toBe(hotels.length);
    expect(new Set(hotelCities.map((c) => c.slug)).size).toBe(
      hotelCities.length,
    );
    for (const city of hotelCities)
      expect(
        searchHotels('', city.slug).every((h) => h.city === city.name),
      ).toBe(true);
    const photo = findHotel('cosmos-moscowvdnh')?.photo;
    expect(photo?.author?.trim()).toBeTruthy();
    expect(photo?.source).toMatch(
      /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/,
    );
    expect(photo?.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
    expect(findHotel('unknown-id')).toBeUndefined();
  });
});
