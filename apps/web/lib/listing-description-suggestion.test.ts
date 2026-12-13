import { expect, test } from 'vitest';
import { suggestListingDescription } from './listing-description-suggestion';

test('turns the supplied facts into readable copy without adding property claims', () => {
  const result = suggestListingDescription({
    facts: '• окна выходят во двор\n- кухня 12,5 м²; рядом парк',
    deal: 'sale',
    propertyType: 'apartment',
    area: 64.5,
  });
  expect(result).toBe(
    'Продаётся квартира площадью 64,5 м².\n\nОкна выходят во двор. Кухня 12,5 м²; рядом парк.\n\nСвяжитесь, чтобы узнать подробности.',
  );
});

test('uses the deal and skips missing or already supplied area', () => {
  expect(
    suggestListingDescription({
      facts: 'площадь: 14 м²',
      deal: 'short_rent',
      propertyType: 'room',
      area: 14,
    }),
  ).toContain('Посуточно сдаётся комната.\n\nПлощадь: 14 м².');
  expect(
    suggestListingDescription({
      facts: 'отдельный вход\n2026. Дом сдан',
      deal: 'long_rent',
      propertyType: '',
      area: Number.NaN,
    }),
  ).toContain(
    'Сдаётся объект недвижимости.\n\nОтдельный вход. 2026. Дом сдан.',
  );
});

test('requires a fact and keeps long output within the editor limit', () => {
  expect(
    suggestListingDescription({
      facts: '  • \n… ',
      deal: 'sale',
      propertyType: 'house',
      area: 100,
    }),
  ).toBe('');
  const result = suggestListingDescription({
    facts: 'окна выходят во двор. '.repeat(400),
    deal: 'sale',
    propertyType: 'house',
  });
  expect(result.length).toBeLessThanOrEqual(4_000);
  expect(result).toMatch(/…\n\nСвяжитесь, чтобы узнать подробности\.$/);
});
