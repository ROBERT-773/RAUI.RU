import { afterEach, expect, test } from 'vitest';
import {
  cleanup,
  render,
  screen,
  within,
  fireEvent,
} from '@testing-library/react';
import { ListingAuthors, ListingAuthorSummary } from './listing-authors';
import type { ListingProfessional } from '../lib/server';

afterEach(cleanup);
const agency: ListingProfessional = {
  kind: 'agency',
  id: 'company',
  imageId: 'logo',
  name: 'Агентство Восток',
  rating: 4.7,
  reviewCount: 25,
  writtenReviewCount: 11,
  activeListings: 24,
};
const agent: ListingProfessional = {
  kind: 'agent',
  id: 'person',
  name: 'Анна Котова',
  imageId: 'portrait',
  registeredMonth: '2021-08',
  experienceYears: 8,
  rating: 5,
  reviewCount: 1,
  writtenReviewCount: 1,
  activeListings: 1,
};

test('agency and agent have independent ratings, portfolios and photo links, without tenure', () => {
  render(
    <ListingAuthors profiles={[agency, agent]} callsAllowed messagesAllowed />,
  );
  const card = screen.getByRole('region', { name: 'Автор объявления' });
  const entries = within(card).getAllByRole('listitem');
  expect(entries).toHaveLength(2);
  for (const [index, p] of [agency, agent].entries()) {
    const row = within(entries[index]!);
    const target = '/professionals/' + p.id;
    const reviewLink = row.getByRole('link', {
      name: index
        ? /Отзывы об агенте «Анна Котова»/
        : /Отзывы об агентстве «Агентство Восток»/,
    });
    expect(reviewLink.getAttribute('href')).toBe(
      target + '#professional-reviews',
    );
    expect(
      row
        .getByRole('link', {
          name: index
            ? '1 объект агента «Анна Котова»'
            : '24 объекта агентства «Агентство Восток»',
        })
        .getAttribute('href'),
    ).toBe(target + '#professional-listings');
    expect(row.getByRole('link', { name: p.name }).getAttribute('href')).toBe(
      target,
    );
    expect(
      row
        .getByRole('link', {
          name: index ? 'Оценить агента' : 'Оценить агентство',
        })
        .getAttribute('href'),
    ).toBe(target + '?review=1#professional-review-form');
    expect(
      row
        .getByText(index ? '1 объект' : '24 объекта')
        .closest('a')
        ?.getAttribute('href'),
    ).toBe(target + '#professional-listings');
    expect(
      row
        .getByText(index ? '1 отзыв' : '11 отзывов')
        .closest('a')
        ?.getAttribute('href'),
    ).toBe(target + '#professional-reviews');
    expect(row.getByText(index ? '1 оценка' : '25 оценок')).toBeTruthy();
    expect(row.getByText(index ? '5,0' : '4,7')).toBeTruthy();
    expect(
      row
        .getByAltText(index ? 'Фото агента' : 'Логотип агентства')
        .getAttribute('src'),
    ).toBe('/api/v1/search' + target + '/image/' + p.imageId);
  }
  expect(screen.queryByText(/2021|На РАУИ с|лет|стаж/i)).toBeNull();
  expect(screen.getByText('Телефон и чат').getAttribute('href')).toBe(
    '#seller-contact',
  );
});
test('hidden rating never appears, and agency without logo is identifiable', () => {
  render(
    <ListingAuthors
      profiles={[{ ...agency, showRating: false, imageId: null }]}
      messagesAllowed
    />,
  );
  expect(screen.queryByText('4,7')).toBeNull();
  expect(screen.queryByText(/25 оценок|Пока нет оценок/)).toBeNull();
  expect(screen.getByText('11 отзывов')).toBeTruthy();
  expect(screen.getByText('АВ')).toBeTruthy();
  expect(screen.getByText('Чат с автором')).toBeTruthy();
  expect(screen.queryByText('Телефон')).toBeNull();
});
test('empty scores, broken photos and access for an owner', () => {
  render(
    <ListingAuthors
      profiles={[
        {
          ...agent,
          rating: null,
          reviewCount: 0,
          writtenReviewCount: 0,
          activeListings: 0,
        },
      ]}
      managed
    />,
  );
  fireEvent.error(screen.getByRole('img'));
  expect(screen.getByText('АК')).toBeTruthy();
  expect(screen.getByText('Пока нет оценок')).toBeTruthy();
  expect(screen.getByText('0 объектов')).toBeTruthy();
  expect(screen.queryByText(/Оценить|Телефон|Чат с автором/)).toBeNull();
});
test('old responses remain navigable and do not invent statistics', () => {
  render(
    <ListingAuthors
      profiles={[{ kind: 'agent', id: 'a', name: 'Анна' }]}
      callsAllowed
    />,
  );
  expect(screen.getByText('Все объекты')).toBeTruthy();
  expect(screen.getByText('Отзывы')).toBeTruthy();
  expect(screen.queryByText(/нет оценок|0 объектов/)).toBeNull();
  expect(screen.getByText('Телефон')).toBeTruthy();
});
test('summary shows agent first and links to the seller block only if a profile is public', () => {
  const view = render(<ListingAuthorSummary profiles={[agency, agent]} />);
  const summary = screen.getByRole('link');
  expect(summary.getAttribute('href')).toBe('#listing-professionals');
  expect(summary.textContent).toBe('Анна КотоваАгентство Восток');
  expect(screen.queryByRole('img')).toBeNull();
  view.rerender(<ListingAuthorSummary />);
  expect(screen.queryByRole('link')).toBeNull();
  view.rerender(<ListingAuthors profiles={[]} sellerType="owner" />);
  expect(screen.getByText('Собственник')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  view.rerender(<ListingAuthors />);
  expect(screen.getAllByText('Автор объявления')).toHaveLength(1);
  expect(
    screen.getByRole('heading', { name: 'Автор объявления', level: 2 }),
  ).toBeTruthy();
  expect(screen.getByText('Публичная карточка недоступна')).toBeTruthy();
});
