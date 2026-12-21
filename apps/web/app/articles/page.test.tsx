import { render, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ArticlesPage from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
}));

test('«Полезное» ведёт к выбору региона и ориентиру цены квартиры', async () => {
  const { getByRole } = render(await ArticlesPage());
  const links = within(getByRole('region', { name: 'Жильё в вашем регионе' }));
  expect(
    links.getByRole('link', { name: 'Выбрать регион' }).getAttribute('href'),
  ).toBe('/articles/regions');
  expect(
    links
      .getByRole('link', { name: 'Узнать ориентир цены квартиры' })
      .getAttribute('href'),
  ).toBe('/services/apartment-prices');
});
