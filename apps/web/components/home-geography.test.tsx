import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { HomeGeography } from './home-geography';

afterEach(cleanup);

test('all catalog regions remain direct, sorted links without a live region response', () => {
  const { container } = render(<HomeGeography regions={[]} />);

  const links = [
    ...container.querySelectorAll(
      'nav[aria-label="Быстрые ссылки по регионам"] a[href]',
    ),
  ];
  const names = links.map((link) => link.textContent ?? '');

  expect(links).toHaveLength(83);
  expect(new Set(links.map((link) => link.getAttribute('href'))).size).toBe(83);
  expect(names).toEqual(
    [...names].sort((first, second) => first.localeCompare(second, 'ru')),
  );
  expect(links.every((link) => !link.closest('details'))).toBe(true);
  expect(
    links.find((link) => link.textContent === 'Москва')?.getAttribute('href'),
  ).toBe('/region/moskva');
  expect(
    container.querySelector('a[href="#raui-footer"]')?.textContent,
  ).toContain('Помощь и контакты');
});

test('featured locations use search routes and appear once outside their native disclosures', () => {
  const { container } = render(<HomeGeography regions={[]} />);

  for (const [location, search] of [
    ['Арбатская', { regionCode: 'moscow', metroStations: ['Арбатская'] }],
    [
      'Невский проспект',
      {
        regionCode: 'saint_petersburg',
        metroStations: ['Невский проспект'],
      },
    ],
    ['Хамовники', { regionCode: 'moscow', district: 'Хамовники' }],
    ['Долгопрудный', { regionCode: 'moscow_oblast', locality: 'Долгопрудный' }],
  ] as const) {
    const link = screen.getByRole('link', { name: location });
    const allMatchingLinks = [...container.querySelectorAll('a')].filter(
      (candidate) => candidate.textContent === location,
    );
    const href = new URL(link.getAttribute('href')!, 'https://raui.ru');

    expect(allMatchingLinks).toHaveLength(1);
    expect(link.closest('details')).toBeNull();
    expect(href.pathname).toBe('/search');
    expect(JSON.parse(href.searchParams.get('definition')!)).toMatchObject(
      search,
    );
  }

  const disclosures = [...container.querySelectorAll('details')];
  expect(disclosures).toHaveLength(4);
  expect(disclosures.every((details) => !details.open)).toBe(true);
});
