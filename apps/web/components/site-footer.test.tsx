import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import SiteFooter from './site-footer';

afterEach(cleanup);

test('homepage footer puts its actions first and keeps one sitemap link', () => {
  render(<SiteFooter variant="home" />);
  const footer = screen.getByRole('contentinfo', {
    name: 'Разделы и контакты РАУИ',
  });
  const inside = within(footer);

  expect(footer.id).toBe('raui-footer');
  expect(
    inside
      .getAllByRole('link')
      .slice(0, 3)
      .map((link) => link.getAttribute('href')),
  ).toEqual([
    '/account?action=register',
    '/?feedback=1#beta-feedback',
    '#page-top',
  ]);
  expect(inside.getAllByText('Карта сайта')).toHaveLength(1);
  expect(
    inside.getByRole('link', { name: 'Карта сайта' }).getAttribute('href'),
  ).toBe('/sitemap');
  expect(
    inside
      .getByRole('link', { name: 'Мобильная версия сайта' })
      .getAttribute('href'),
  ).toBe('/services#mobile');
  expect(footer.querySelectorAll('details')).toHaveLength(3);
  expect(footer.querySelectorAll('details[open]')).toHaveLength(0);
  expect(inside.queryByText('Поиск на карте')).toBeNull();
  expect(inside.queryByText('Новости недвижимости')).toBeNull();
  expect(
    inside.getByRole('link', { name: 'info@raui.ru' }).getAttribute('href'),
  ).toBe('mailto:info@raui.ru');
});
