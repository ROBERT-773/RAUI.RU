import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import { homeSearchDefinition } from '../lib/home-search-definition';
import HomeSearchAutocomplete, {
  type HomeSearchChoice,
} from './home-search-autocomplete';

vi.mock('../lib/client', () => ({ api: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function Search({ onPick }: { onPick?: (choice: HomeSearchChoice) => void }) {
  const [query, setQuery] = useState('');
  return (
    <HomeSearchAutocomplete
      name="q"
      regionCode="moscow"
      value={query}
      onChange={(value, choice) => {
        setQuery(value);
        if (choice) onPick?.(choice);
      }}
    />
  );
}

test('debounces regional lookups, groups the responses and selects by keyboard', async () => {
  vi.useFakeTimers();
  const onPick = vi.fn();
  vi.mocked(api).mockImplementation(async (path) => {
    const url = new URL(path, 'https://raui.test');
    const kind = url.searchParams.get('kind');
    if (kind === 'district')
      return {
        items: [
          { district: 'Тверской', locality: 'Москва', regionCode: 'moscow' },
        ],
      };
    return {
      items: [
        {
          id: 'fixture',
          name: 'Тверской двор',
          locality: 'Москва',
          regionCode: 'moscow',
        },
      ],
    };
  });
  render(<Search onPick={onPick} />);

  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'Т' } });
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(api).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'Тве' } });
  expect(api).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(
    vi
      .mocked(api)
      .mock.calls.every(([path]) => path.includes('regionCode=moscow')),
  ).toBe(true);
  const list = screen.getByRole('listbox', { name: 'Подсказки мест' });
  expect(within(list).getByRole('group', { name: 'Районы' })).toBeTruthy();
  expect(within(list).getByRole('group', { name: 'Метро и МЦД' })).toBeTruthy();
  expect(
    within(list).getByRole('group', { name: 'Жилые комплексы' }),
  ).toBeTruthy();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input.getAttribute('aria-activedescendant')).toBeTruthy();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onPick).toHaveBeenCalledExactlyOnceWith({
    kind: 'district',
    label: 'Тверской',
    locality: 'Москва',
    regionCode: 'moscow',
  });
  expect((input as HTMLInputElement).value).toBe('Тверской');
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(input, { target: { value: 'Тве' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect((input as HTMLInputElement).value).toBe('Тве');
  expect(input.getAttribute('aria-expanded')).toBe('false');
});

test('ignores a slower response after the search text changes', async () => {
  vi.useFakeTimers();
  let resolveSlow: ((data: unknown) => void) | undefined;
  vi.mocked(api).mockImplementation((path) => {
    const url = new URL(path, 'https://raui.test');
    const term = url.searchParams.get('q');
    if (url.searchParams.get('kind') !== 'district')
      return Promise.resolve({ items: [] });
    if (term === 'Арб')
      return new Promise((resolve) => {
        resolveSlow = resolve;
      });
    return Promise.resolve({
      items: [
        { district: 'Тверской', locality: 'Москва', regionCode: 'moscow' },
      ],
    });
  });
  render(<Search />);
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'Арб' } });
  await act(async () => vi.advanceTimersByTimeAsync(300));
  fireEvent.change(input, { target: { value: 'Тве' } });
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(screen.getByRole('option', { name: 'Тверской, Москва' })).toBeTruthy();
  await act(async () => {
    resolveSlow?.({
      items: [{ district: 'Арбат', locality: 'Москва', regionCode: 'moscow' }],
    });
  });
  expect(screen.queryByRole('option', { name: 'Арбат, Москва' })).toBeNull();
});

test('builds exact regional filters without combining district and legacy geography', () => {
  const common = {
    deal: 'sale',
    category: 'apartments_for_sale',
    regionCode: 'moscow',
    allowComplex: true,
  } as const;
  expect(
    homeSearchDefinition({
      ...common,
      choice: {
        kind: 'district',
        regionCode: 'moscow',
        label: 'Тверской',
        locality: 'Москва',
      },
    }),
  ).toEqual({
    dealType: 'sale',
    categoryGroup: 'apartments_for_sale',
    limit: 20,
    geoAreas: [
      {
        regionCode: 'moscow',
        districts: [{ locality: 'Москва', district: 'Тверской' }],
      },
    ],
  });
  expect(
    homeSearchDefinition({
      ...common,
      choice: { kind: 'metro', regionCode: 'moscow', label: 'Тверская' },
    }),
  ).toMatchObject({
    regionCode: 'moscow',
    metroStations: ['Тверская'],
  });
  expect(
    homeSearchDefinition({
      ...common,
      allowComplex: false,
      choice: { kind: 'complex', label: 'ЖК', id: 'fixture' },
    }),
  ).toBeUndefined();
  expect(
    homeSearchDefinition({
      ...common,
      choice: {
        kind: 'metro',
        regionCode: 'saint_petersburg',
        label: 'Пушкинская',
      },
    }),
  ).toBeUndefined();
});
