import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { hotelSuggestionEntries, searchHotels } from '../lib/hotels';
import HotelSearch from './hotel-search';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

afterEach(() => {
  cleanup();
  push.mockClear();
});

function renderSearch(city?: string) {
  const action = city ? '/hotels/cities/' + city : '/hotels';
  render(
    <HotelSearch
      action={action}
      initialQuery=""
      entries={hotelSuggestionEntries(city)}
    />,
  );
  return screen.getByRole<HTMLInputElement>('combobox', {
    name: city ? 'Отель или адрес' : 'Город, отель или адрес',
  });
}

test('поиск внутри города предлагает отели без перехода на ту же страницу', () => {
  const input = renderSearch('kazan');
  fireEvent.change(input, { target: { value: 'Казань' } });
  expect(screen.queryByRole('group', { name: 'Города' })).toBeNull();
  expect(screen.getAllByRole('option')).toHaveLength(3);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(push).toHaveBeenCalledTimes(1);
  expect(searchHotels('', 'kazan').map((h) => h.path)).toContain(
    push.mock.calls[0]?.[0],
  );
});

test('city suggestions support keyboard navigation and Escape keeps the query', () => {
  const input = renderSearch();
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(input, { target: { value: 'Каз' } });
  const cities = screen.getByRole('group', { name: 'Города' });
  const result = within(cities).getByRole('option', { name: 'Казань' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input.getAttribute('aria-activedescendant')).toBe(result.id);
  expect(result.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(result.getAttribute('aria-selected')).toBe('false');
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  expect(result.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(input.value).toBe('Каз');
  expect(input.getAttribute('aria-activedescendant')).toBeNull();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
  expect(push).toHaveBeenCalledExactlyOnceWith('/hotels/cities/kazan');
});

test('the real catalog offers partial Saint Petersburg and separates hotels from Nevsky addresses', () => {
  const input = renderSearch();
  fireEvent.change(input, { target: { value: 'Санкт-Пет' } });
  expect(
    within(screen.getByRole('group', { name: 'Города' })).getByRole('option', {
      name: 'Санкт-Петербург',
    }),
  ).toBeTruthy();
  fireEvent.change(input, { target: { value: 'Невский' } });
  expect(
    within(screen.getByRole('group', { name: 'Адреса' })).getAllByRole(
      'option',
      {
        name: /Невск/i,
      },
    ).length,
  ).toBeGreaterThan(0);
  expect(
    within(screen.getByRole('group', { name: 'Отели' })).getAllByRole('option')
      .length,
  ).toBeGreaterThan(0);
});

test('hotel choices come from the current city and open the real card', () => {
  const input = renderSearch('kazan');
  fireEvent.change(input, { target: { value: 'Космос Москва' } });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Подсказок нет');
  fireEvent.change(input, { target: { value: 'сафар' } });
  const hotels = screen.getByRole('group', { name: 'Отели' });
  const hotel = within(hotels).getByRole('option', { name: /Сафар-отель/ });
  expect(fireEvent.mouseDown(hotel)).toBe(false);
  fireEvent.click(hotel);
  expect(push).toHaveBeenCalledExactlyOnceWith('/hotels/amaks-kazan');
});

test('an address uses the existing city GET search and unselected text can submit normally', () => {
  const input = renderSearch('kazan');
  fireEvent.change(input, { target: { value: 'Односторонка' } });
  const addresses = screen.getByRole('group', { name: 'Адреса' });
  fireEvent.click(
    within(addresses).getByRole('option', { name: /Односторонка Гривки/ }),
  );
  const selected = new URL(push.mock.calls[0]![0], 'https://raui.example');
  expect(selected.pathname).toBe('/hotels/cities/kazan');
  expect(selected.hash).toBe('#hotel-results');
  const query = selected.searchParams.get('q');
  expect(query).toBe('г. Казань, Односторонка Гривки, 1');
  expect(searchHotels(query!, 'kazan').map(({ slug }) => slug)).toContain(
    'amaks-kazan',
  );
  push.mockClear();
  fireEvent.change(input, { target: { value: 'Бауман' } });
  expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
  const search = screen.getByRole<HTMLFormElement>('search', {
    name: 'Поиск отелей',
  });
  expect(search.getAttribute('action')).toBe(
    '/hotels/cities/kazan#hotel-results',
  );
  expect(search.getAttribute('method')).toBe('get');
  expect(new FormData(search).get('q')).toBe('Бауман');
  expect(push).not.toHaveBeenCalled();
});
