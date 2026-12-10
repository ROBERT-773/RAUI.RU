import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { Card } from './card';
import { track } from '../lib/client';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  track: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const listing = {
  id: 'flat-17',
  title: 'Квартира у парка',
  price: 9_999_999,
  deal_type: 'sale',
  address: 'Москва, улица Лесная, 17',
  attributes: { area: '50.5', rooms: 2, floor: '4', floors: 12 },
  media: [{ id: 'photo', url: '/v1/media/photo/small' }],
};

test('a home preview shows walking time and complex name with compact facts', () => {
  render(
    <Card
      compactHome
      listing={{
        ...listing,
        locality: 'Москва',
        attributes: {
          ...listing.attributes,
          metro: 'Сокол',
          metro_walk_minutes: 8,
        },
        overview: { complexName: 'Четвёртый квартал' },
      }}
      summary="Полное описание квартиры"
    />,
  );

  expect(screen.getByText('8 мин пешком', { exact: false })).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: /Квартира у парка/, level: 5 }),
  ).toBeTruthy();
  expect(screen.getByText(/ЖК Четвёртый квартал/)).toBeTruthy();
  expect(screen.queryByText('Полное описание квартиры')).toBeNull();
});

test('a home preview prefers nearby metro and falls back to MCD without adding route minutes', () => {
  const { rerender } = render(
    <Card
      compactHome
      listing={{ ...listing, latitude: 55.941, longitude: 37.522 }}
    />,
  );

  expect(screen.getByText('Метро Физтех')).toBeTruthy();
  expect(screen.queryByText('МЦД Долгопрудная')).toBeNull();
  expect(screen.queryByText(/мин пешком|мин на транспорте/)).toBeNull();

  rerender(
    <Card
      compactHome
      listing={{ ...listing, latitude: 56.013512, longitude: 37.484861 }}
    />,
  );

  expect(screen.getByText('МЦД Лобня')).toBeTruthy();
  expect(screen.getByTitle('МЦД-1').style.backgroundColor).toBe(
    'rgb(245, 165, 40)',
  );
  expect(screen.queryByText(/мин пешком|мин на транспорте/)).toBeNull();
});

test('a saved later station takes priority over an automatic suggestion', () => {
  render(
    <Card
      listing={{
        ...listing,
        latitude: 55.941,
        longitude: 37.522,
        attributes: {
          ...listing.attributes,
          metro_3: 'Физтех',
          metro_3_transit_minutes: 12,
          metro_4: ' физтех ',
        },
      }}
    />,
  );

  expect(screen.getAllByText('Метро Физтех')).toHaveLength(1);
  expect(screen.getByText(/12 мин на транспорте/)).toBeTruthy();
  expect(screen.queryByText('МЦД Долгопрудная')).toBeNull();
});

test.each(['home', 'list', 'map'] as const)(
  'keeps contact actions in the detailed card for %s previews',
  (mode) => {
    render(
      <Card
        listing={{
          ...listing,
          overview: { callsAllowed: true, messagesAllowed: true },
        }}
        compactHome={mode === 'home'}
        {...(mode === 'home'
          ? {}
          : { searchContext: { definition: '{}', mode } })}
        actions={<button>На карте</button>}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Позвонить' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Написать' })).toBeNull();
    expect(
      screen.getByRole('link', { name: new RegExp(listing.title) }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'На карте' })).toBeTruthy();
  },
);

test.each(['map', 'list'] as const)(
  'cover and title share one %s result link and one tracking event per click',
  async (mode) => {
    const action = vi.fn();
    const context = { definition: JSON.stringify({ q: 'Парк & пруд' }), mode };
    const user = userEvent.setup();
    render(
      <div onClick={(event) => event.preventDefault()}>
        <Card
          listing={listing}
          searchContext={context}
          actions={<button onClick={action}>В избранное</button>}
        />
      </div>,
    );
    const article = screen.getByRole('article');
    const link = within(article).getByRole('link', { name: listing.title });
    const title = within(link).getByText(listing.title);
    const image = article.querySelector('img')!;
    expect(image.closest('a')).toBe(link);
    expect(
      screen.getByRole('heading', { name: listing.title }).contains(link),
    ).toBe(true);
    expect(within(article).getAllByRole('link')).toHaveLength(1);
    const url = new URL(link.getAttribute('href')!, 'https://example.test');
    expect(url.pathname).toBe('/listings/flat-17');
    expect(Object.fromEntries(url.searchParams)).toEqual(context);

    fireEvent.click(image);
    expect(track).toHaveBeenCalledExactlyOnceWith({
      type: 'result_viewed',
      listingId: listing.id,
    });
    fireEvent.click(title);
    expect(track).toHaveBeenCalledTimes(2);
    const favorite = within(article).getByRole('button', {
      name: 'В избранное',
    });
    expect(favorite.closest('a')).toBeNull();
    await user.tab();
    expect(document.activeElement).toBe(link);
    await user.tab();
    expect(document.activeElement).toBe(
      within(article).getByRole('button', { name: 'Добавить в избранное' }),
    );
    await user.tab();
    expect(document.activeElement).toBe(favorite);
    await user.keyboard('{Enter}');
    expect(action).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledTimes(2);
  },
);

test('formats valid sale facts and keeps the photo placeholder out of the link name', () => {
  render(<Card listing={{ ...listing, media: [] }} />);
  const link = screen.getByRole('link', { name: listing.title });
  expect(link.getAttribute('href')).toBe('/listings/flat-17');
  expect(screen.getByText('Фото пока нет').closest('a')).toBe(link);
  expect(screen.getByText('50,5 м² · 2 комн. · 4/12 этаж')).toBeTruthy();
  expect(screen.getByText(/198\s020\s₽\/м²/)).toBeTruthy();
});

test.each([
  ['long_rent', '/ мес.'],
  ['short_rent', '/ сутки'],
])('keeps the rental price period for %s', (deal, period) => {
  const { container } = render(
    <Card listing={{ ...listing, deal_type: deal }} />,
  );
  expect(container.querySelector('.price')?.textContent).toContain(period);
  expect(container.textContent).not.toContain('₽/м²');
});

test('displays a studio, a zero floor and a basement without inventing a storey count', () => {
  const { rerender } = render(
    <Card listing={{ ...listing, attributes: { rooms: 0, floor: 0 } }} />,
  );
  expect(screen.getByText('Студия · 0 этаж')).toBeTruthy();
  rerender(
    <Card listing={{ ...listing, attributes: { floor: -1, floors: 5 } }} />,
  );
  expect(screen.getByText('-1/5 этаж')).toBeTruthy();
  rerender(<Card listing={{ ...listing, attributes: { floors: 5 } }} />);
  expect(screen.getByText('Этажей в доме — 5')).toBeTruthy();
});

test.each([
  {},
  { area: 0, rooms: -1, floor: 8, floors: 3 },
  { area: ' ', rooms: false, floor: '', floors: NaN },
  { area: Infinity, rooms: {}, floor: 1.5, floors: 'пять' },
])(
  'omits missing or contradictory facts and undefined unit prices',
  (attributes) => {
    const { container } = render(<Card listing={{ ...listing, attributes }} />);
    expect(container.textContent).not.toMatch(/м²|комн\.|этаж|NaN|Infinity|—/i);
  },
);

test('does not present a zero sale price as a price per square metre', () => {
  const { container } = render(<Card listing={{ ...listing, price: 0 }} />);
  expect(container.textContent).not.toMatch(/₽\/м²|NaN|Infinity/);
});

test('search previews distinguish taps, horizontal swipes, vertical scrolling and retry', () => {
  const photos = ['a', 'b', 'c'].map((id) => ({
    id,
    url: '/v1/media/' + id + '/small',
  }));
  render(
    <div onClick={(event) => event.preventDefault()}>
      <Card
        listing={{ ...listing, media: photos, photoCount: 3 }}
        searchContext={{ definition: '{}', mode: 'list' }}
      />
    </div>,
  );
  const next = screen.getByRole('button', { name: 'Следующее фото' });
  const link = screen.getByRole('link', { name: listing.title });
  const frame = screen
    .getByRole('article')
    .querySelector('img')!.parentElement!;
  const selected = () =>
    new URL(
      link.getAttribute('href')!,
      'https://example.test',
    ).searchParams.get('photo');
  expect(selected()).toBe('a');
  expect(screen.getByRole('article').querySelectorAll('img')).toHaveLength(1);
  expect(next.closest('a')).toBeNull();
  fireEvent.click(next);
  expect(selected()).toBe('b');
  expect(track).not.toHaveBeenCalled();
  function gesture(x: number, y: number) {
    fireEvent.touchStart(frame, { touches: [{ clientX: 120, clientY: 120 }] });
    fireEvent.touchEnd(frame, {
      touches: [],
      changedTouches: [{ clientX: x, clientY: y }],
    });
  }
  gesture(112, 45);
  expect(selected()).toBe('b');
  fireEvent.click(frame, { detail: 1 });
  expect(track).not.toHaveBeenCalled();
  gesture(45, 116);
  expect(selected()).toBe('c');
  fireEvent.click(frame, { detail: 1 });
  expect(track).not.toHaveBeenCalled();
  gesture(120, 120);
  fireEvent.click(frame, { detail: 1 });
  expect(track).toHaveBeenCalledTimes(1);
  fireEvent.error(frame.querySelector('img')!);
  expect(screen.getByText('Не удалось загрузить фото')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(new URL(frame.querySelector('img')!.src).pathname).toBe(
    '/api/v1/media/c/small',
  );
  expect(screen.getByText('3 из 3')).toBeTruthy();
});
