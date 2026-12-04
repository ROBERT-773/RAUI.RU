import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import SavedListingPreview from './saved-listing-preview';

afterEach(cleanup);

test('previews saved fields and excludes photos that are still processing', () => {
  render(
    <SavedListingPreview
      listing={{
        title: 'Квартира у парка',
        deal_type: 'sale',
        price: '5000000',
        description: 'Сохранённое описание',
      }}
      property={{
        category_code: 'apartment',
        attributes: {},
        address: { formatted: 'Москва, улица 1' },
      }}
      propertyFields={[]}
      media={[
        { id: 'pending', kind: 'photo', state: 'processing' },
        { id: 'plan', kind: 'floor_plan', state: 'ready' },
        { id: 'photo', kind: 'photo', state: 'ready' },
        { id: 'next', kind: 'photo', state: 'ready' },
      ]}
    />,
  );
  const heading = screen.getByRole('heading', {
    name: 'Квартира у парка',
  });
  expect(heading.closest('details')).toBeNull();
  expect(screen.getByText('Сохранённое описание')).toBeTruthy();
  expect(screen.getByText('Москва, улица 1')).toBeTruthy();
  expect(
    screen.getAllByRole('img').map((image) => image.getAttribute('src')),
  ).toEqual([
    '/api/v1/media/photo/small',
    '/api/v1/media/next/small',
    '/api/v1/media/plan/small',
  ]);
  const price = screen.getByText(/5\s000\s000/);
  expect(
    screen.getAllByRole('img')[0]!.compareDocumentPosition(price) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test('external media displays only safe links and hides absent media for older listings', () => {
  const listing = {
    title: 'Квартира',
    deal_type: 'sale',
    price: null,
    description: '',
  };
  const props = { property: null, propertyFields: [], media: [] };
  const view = render(<SavedListingPreview {...props} listing={listing} />);
  expect(screen.queryAllByRole('link')).toHaveLength(0);
  const media = {
    videoUrl: 'https://video.example/flat',
    virtualTourUrl: 'https://tour.example/flat',
  };
  view.rerender(
    <SavedListingPreview
      {...props}
      listing={{ ...listing, externalMedia: media }}
    />,
  );
  const links = screen.getAllByRole('link');
  expect(links.map((l) => l.getAttribute('href'))).toEqual(
    Object.values(media),
  );
  for (const link of links) {
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  }
  view.rerender(
    <SavedListingPreview
      {...props}
      listing={{
        ...listing,
        externalMedia: {
          videoUrl: 'http://video.example/a',
          virtualTourUrl: 'https://user:pass@tour.example/a',
        },
      }}
    />,
  );
  expect(screen.queryAllByRole('link')).toHaveLength(0);
});

test('показывает сохранённый тип продажи владельцу', () => {
  const listing = {
    title: 'Квартира',
    deal_type: 'sale',
    price: null,
    description: '',
  };
  const props = { property: null, propertyFields: [], media: [] };
  const view = render(<SavedListingPreview {...props} listing={listing} />);
  expect(screen.getByText('Тип продажи')).toBeTruthy();
  expect(screen.getByText('Не указан')).toBeTruthy();
  view.rerender(
    <SavedListingPreview
      {...props}
      listing={{ ...listing, terms: { saleType: 'alternative' } }}
    />,
  );
  expect(screen.getByText('Альтернативная продажа')).toBeTruthy();
  expect(screen.queryByText('Не указан')).toBeNull();
});
