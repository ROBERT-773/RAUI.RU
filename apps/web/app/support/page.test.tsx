import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { site } from '../../lib/server';
import SiteFooter from '../../components/site-footer';
import TermsPage from '../terms/page';
import SupportPage, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'support-test' }),
  cookies: async () => ({ has: () => false }),
}));

afterEach(cleanup);

test('Справка сохраняет адрес, превью ссылки и разметку', async () => {
  const { container } = render(
    await SupportPage({
      searchParams: Promise.resolve({ q: 'ТЕСТОВЫЙ_ВОПРОС' }),
    }),
  );
  const url = site + '/support';
  expect(metadata.title).toBeTruthy();
  expect(metadata.description).toContain('восстановить доступ');
  expect(metadata.alternates?.canonical).toBe(url);
  expect(metadata.openGraph).toMatchObject({
    type: 'website',
    title: metadata.title,
    description: metadata.description,
    url,
    locale: 'ru_RU',
    images: [{ url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' }],
  });
  const ld = container.querySelectorAll('script[type="application/ld+json"]');
  expect(ld).toHaveLength(1);
  expect(ld[0]?.getAttribute('nonce')).toBe('support-test');
  expect(JSON.parse(ld[0]?.textContent ?? '{}')).toMatchObject({
    '@type': 'ContactPage',
    name: metadata.title,
    description: metadata.description,
    url,
  });
  expect(ld[0]?.textContent).not.toContain('ТЕСТОВЫЙ_ВОПРОС');
});

test('поиск по вопросу со знаками препинания переводит к ответам', async () => {
  render(
    await SupportPage({
      searchParams: Promise.resolve({ q: '  НЕ приходит код?!' }),
    }),
  );
  expect(screen.getByText('Не приходит код')).toBeTruthy();
  expect(screen.getByRole('search').getAttribute('action')).toBe(
    '/support#questions-title',
  );
  expect(screen.getByText('Результаты поиска').tabIndex).toBe(-1);
});

test('только знаки препинания не раскрывают все статьи', async () => {
  render(await SupportPage({ searchParams: Promise.resolve({ q: '???' }) }));
  expect(screen.getByText(/ничего не найдено/)).toBeTruthy();
  expect(screen.queryByText('Не приходит код')).toBeNull();
});

test('links the public support contacts and company details from the footer and terms', async () => {
  render(
    <>
      <SiteFooter />
      {await SupportPage({ searchParams: Promise.resolve({}) })}
      {await TermsPage()}
    </>,
  );
  const footer = within(screen.getByRole('contentinfo'));
  expect(
    footer
      .getByRole('link', { name: 'О компании и реквизиты' })
      .getAttribute('href'),
  ).toBe('/support#company-details');

  const supportPage = within(
    screen.getByRole('heading', { name: 'Служба поддержки' }).closest('main')!,
  );
  for (const section of [footer, supportPage]) {
    expect(
      section.getByRole('link', { name: 'info@raui.ru' }).getAttribute('href'),
    ).toBe('mailto:info@raui.ru');
    expect(
      section
        .getByRole('link', { name: '+7 495 211-04-05' })
        .getAttribute('href'),
    ).toBe('tel:+74952110405');
  }

  const company = supportPage.getByRole('region', { name: 'Оператор сайта' });
  expect(company.id).toBe('company-details');
  expect(within(company).getByText('ООО «РАУИ»')).toBeTruthy();
  expect(within(company).getByText('5008060441')).toBeTruthy();
  expect(within(company).getByText('1125047019833')).toBeTruthy();
  expect(within(company).getByText(/проспект Пацаева/)).toBeTruthy();

  const terms = within(
    screen
      .getByRole('heading', { name: 'Пользовательское соглашение' })
      .closest('main')!,
  );
  expect(
    terms
      .getByRole('link', { name: 'О компании и реквизиты' })
      .getAttribute('href'),
  ).toBe('/support#company-details');
});

test('shows the public questions and real recovery and publication links', async () => {
  render(await SupportPage({ searchParams: Promise.resolve({}) }));
  expect(screen.getByLabelText('Поиск по справке')).toBeTruthy();
  expect(screen.getByText('Не приходит код')).toBeTruthy();
  expect(screen.getByText('Как правильно указать адрес?')).toBeTruthy();
  expect(screen.getByText('Восстановить доступ').getAttribute('href')).toBe(
    '/account/forgot-password',
  );
  expect(screen.getByText('Разместить объявление').getAttribute('href')).toBe(
    '/account/listings/new',
  );
  expect(screen.getByText('Все вопросы').getAttribute('href')).toBe(
    '/support?all=1',
  );
});

test('searches the complete help collection including questions outside the frequent list', async () => {
  render(
    await SupportPage({
      searchParams: Promise.resolve({ q: '  КОНТАКТЫ изменить ' }),
    }),
  );
  expect(screen.getByText('Как изменить контакты в объявлениях?')).toBeTruthy();
  expect(screen.queryByText('Не приходит код')).toBeNull();
  expect(screen.getByText('Настроить контакты').getAttribute('href')).toBe(
    '/account?section=contacts#contact-settings',
  );
});

test('offers the full question list when no article matches', async () => {
  render(
    await SupportPage({
      searchParams: Promise.resolve({ q: 'несуществующийраздел' }),
    }),
  );
  expect(screen.getByText(/ничего не найдено/)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Все вопросы' }).getAttribute('href'),
  ).toBe('/support?all=1');
});

test('finds the placement guide by its name', async () => {
  render(
    await SupportPage({
      searchParams: Promise.resolve({ q: 'правила размещения' }),
    }),
  );
  expect(
    screen.getByText('Правила размещения объявлений').getAttribute('href'),
  ).toBe('/support/placement-rules');
});
