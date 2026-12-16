import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { api } from '../lib/client';
import ListingStationChoices from './listing-station-choices';

vi.mock('../lib/client', () => ({ api: vi.fn() }));
vi.mock('../lib/metro-geography.json', () => ({
  default: [
    ...Array.from({ length: 14 }, (_, index) => ({
      name: `Станция ${String(index + 1).padStart(2, '0')}`,
      lat: 55.751 + index / 1_000,
      lng: 37.6,
      city: 'Москва',
    })),
    {
      name: 'Площадь Восстания',
      lat: 59.93,
      lng: 30.36,
      city: 'Санкт-Петербург',
    },
    {
      name: 'За пределами радиуса',
      lat: 55.84,
      lng: 37.6,
      city: 'Москва',
    },
  ],
}));

const request = vi.mocked(api);
const moscow = { lat: 55.75, lon: 37.6 };
const petersburg = { lat: 59.93, lon: 30.36 };

afterEach(() => {
  cleanup();
  request.mockReset();
});

test.each([
  ['moscow', 4],
  ['moscow_oblast', 3],
] as const)(
  'shows the fastest confirmed options and caps the shortlist in %s',
  async (regionCode, limit) => {
    request.mockResolvedValue({
      routes: [
        { walkMinutes: null, transitMinutes: null },
        { walkMinutes: 32, transitMinutes: 35 },
        { walkMinutes: null, transitMinutes: 30 },
        { walkMinutes: 12, transitMinutes: 8 },
        { walkMinutes: 18, transitMinutes: 4 },
        { walkMinutes: 9, transitMinutes: null },
        ...Array.from({ length: 6 }, () => ({
          walkMinutes: null,
          transitMinutes: null,
        })),
      ],
    });
    render(
      <ListingStationChoices
        point={moscow}
        regionCode={regionCode}
        attributes={{}}
        onChange={vi.fn()}
      />,
    );
    const stations = await screen.findByRole('list', {
      name: 'Варианты станций',
    });
    const choices = within(stations).getAllByRole('button');
    expect(choices.map((choice) => choice.textContent?.slice(0, 10))).toEqual(
      ['Станция 05', 'Станция 04', 'Станция 06', 'Станция 03'].slice(0, limit),
    );
    expect(choices[0]?.textContent).toContain('Пешком 18 мин');
    expect(choices[0]?.textContent).toContain('На транспорте 4 мин');
    expect(choices[2]?.textContent).not.toContain('На транспорте');
    expect(request).toHaveBeenCalledExactlyOnceWith(
      'v1/geo/travel-time/stations',
      'POST',
      {
        from: moscow,
        targets: Array.from({ length: 12 }, (_, index) => ({
          lat: 55.751 + index / 1_000,
          lon: 37.6,
        })),
      },
    );
  },
);

test('changing slots preserves other edits, swaps existing values and can clear the additional station', async () => {
  request.mockResolvedValue({
    routes: Array.from({ length: 12 }, (_, index) => ({
      walkMinutes: index < 3 ? 10 + index : null,
      transitMinutes: index === 1 ? 5 : null,
    })),
  });
  const attributes = {
    metro: 'Станция 01',
    metro_walk_minutes: 23,
    metro_transit_minutes: 15,
    additional_metro: 'Станция 02',
    additional_metro_walk_minutes: '24',
    additional_metro_transit_minutes: '16',
  };
  const onChange = vi.fn();
  render(
    <ListingStationChoices
      point={moscow}
      regionCode="moscow"
      attributes={attributes}
      onChange={onChange}
    />,
  );
  const stations = within(
    await screen.findByRole('list', { name: 'Варианты станций' }),
  );
  expect(
    screen.getByRole('button', { name: /Основная.*Станция 01/ }),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: /Вторая.*Станция 02/ }),
  ).toBeTruthy();
  const selected = stations.getByRole('button', { name: /Станция 01/ });
  expect(selected.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(selected);
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(stations.getByRole('button', { name: /Станция 03/ }));
  expect(onChange).toHaveBeenLastCalledWith({
    metro: 'Станция 03',
    metro_walk_minutes: '12',
    metro_transit_minutes: '',
  });
  fireEvent.click(stations.getByRole('button', { name: /Станция 02/ }));
  expect(onChange).toHaveBeenLastCalledWith({
    metro: 'Станция 02',
    metro_walk_minutes: '24',
    metro_transit_minutes: '16',
    additional_metro: 'Станция 01',
    additional_metro_walk_minutes: '23',
    additional_metro_transit_minutes: '15',
  });
  fireEvent.click(screen.getByRole('button', { name: /Вторая.*Станция 02/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Убрать вторую' }));
  expect(onChange).toHaveBeenLastCalledWith({
    additional_metro: '',
    additional_metro_walk_minutes: '',
    additional_metro_transit_minutes: '',
  });
});

test('ignores a previous address response and displays no unconfirmed station', async () => {
  let resolveFirst!: (result: { routes: unknown[] }) => void;
  request
    .mockReturnValueOnce(new Promise((resolve) => (resolveFirst = resolve)))
    .mockResolvedValueOnce({
      routes: [{ walkMinutes: 31, transitMinutes: null }],
    });
  const props = { attributes: {}, onChange: vi.fn() };
  const view = render(
    <ListingStationChoices {...props} point={moscow} regionCode="moscow" />,
  );
  view.rerender(
    <ListingStationChoices
      {...props}
      point={petersburg}
      regionCode="saint_petersburg"
    />,
  );
  await act(async () =>
    resolveFirst({
      routes: Array.from({ length: 12 }, () => ({
        walkMinutes: 3,
        transitMinutes: null,
      })),
    }),
  );
  expect(request.mock.calls[1]?.[2]).toEqual({
    from: petersburg,
    targets: [petersburg],
  });
  expect(screen.queryByRole('list', { name: 'Варианты станций' })).toBeNull();
  expect(props.onChange).not.toHaveBeenCalled();
});

test.each([
  ['moscow', 4],
  ['moscow_oblast', 3],
] as const)(
  'adds selected stations in %s up to its limit of %i',
  async (regionCode, limit) => {
    request.mockResolvedValue({
      routes: Array.from({ length: 12 }, (_, index) => ({
        walkMinutes: index < 4 ? 5 + index : null,
        transitMinutes: index === 3 ? 8 : null,
      })),
    });
    const saved = vi.fn();
    function Form() {
      const [attributes, setAttributes] = useState<Record<string, string>>({
        metro: 'Станция 01',
        additional_metro: 'Станция 02',
      });
      return (
        <ListingStationChoices
          point={moscow}
          regionCode={regionCode}
          attributes={attributes}
          onChange={(patch) => {
            saved(patch);
            setAttributes({ ...attributes, ...patch });
          }}
        />
      );
    }
    render(<Form />);
    const stations = within(
      await screen.findByRole('list', { name: 'Варианты станций' }),
    );
    const addStation = () =>
      screen.getByRole('button', { name: 'Добавить станцию' });
    fireEvent.click(addStation());
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Третья' }),
    );
    expect(
      (
        stations.getByRole('button', {
          name: /Станция 02/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(stations.getByRole('button', { name: /Станция 03/ }));
    expect(saved).toHaveBeenLastCalledWith({
      metro_3: 'Станция 03',
      metro_3_walk_minutes: '7',
      metro_3_transit_minutes: '',
    });
    if (limit === 4) {
      fireEvent.click(addStation());
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Четвёртая' }),
      );
      fireEvent.click(stations.getByRole('button', { name: /Станция 04/ }));
      expect(saved).toHaveBeenLastCalledWith({
        metro_4: 'Станция 04',
        metro_4_walk_minutes: '8',
        metro_4_transit_minutes: '8',
      });
    }
    expect(
      screen.queryByRole('button', { name: 'Добавить станцию' }),
    ).toBeNull();
  },
);

test('keeps restored manual stations visible when routes cannot be confirmed', async () => {
  request.mockRejectedValue(new Error('Routes unavailable'));
  const onChange = vi.fn();
  render(
    <ListingStationChoices
      point={moscow}
      regionCode="moscow"
      attributes={{ metro: 'Сохранённая станция', metro_walk_minutes: '28' }}
      onChange={onChange}
    />,
  );
  await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  expect(
    screen.getByRole('button', { name: /Основная.*Сохранённая станция/ }),
  ).toBeTruthy();
  expect(screen.queryByRole('list', { name: 'Варианты станций' })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

test('повтор после сбоя расчёта не изменяет выбор станции', async () => {
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    routes: [{ walkMinutes: 7, transitMinutes: null }],
  });
  const onChange = vi.fn();
  render(
    <ListingStationChoices
      point={moscow}
      regionCode="moscow"
      attributes={{}}
      onChange={onChange}
      collapsible
    />,
  );
  const retry = await screen.findByRole('button', { name: 'Повторить расчёт' });
  expect(screen.getByRole('alert').textContent).toMatch(/до станций/);
  fireEvent.click(retry);
  fireEvent.click(await screen.findByText('Метро и МЦД'));
  expect(
    await screen.findByRole('button', { name: /Станция 01.*Пешком 7 мин/ }),
  ).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
  expect(onChange).not.toHaveBeenCalled();
});

test('moving an older station to the third place drops only invalid route times', async () => {
  request.mockResolvedValue({
    routes: Array.from({ length: 12 }, (_, index) => ({
      walkMinutes: index < 3 ? 5 + index : null,
      transitMinutes: null,
    })),
  });
  const onChange = vi.fn();
  render(
    <ListingStationChoices
      point={moscow}
      regionCode="moscow"
      attributes={{
        metro: 'Станция 01',
        metro_walk_minutes: '6.5',
        metro_transit_minutes: 8,
        additional_metro: 'Станция 02',
        metro_3: 'Станция 03',
        metro_3_walk_minutes: '7',
      }}
      onChange={onChange}
    />,
  );
  const stations = within(
    await screen.findByRole('list', { name: 'Варианты станций' }),
  );
  fireEvent.click(screen.getByRole('button', { name: /Третья.*Станция 03/ }));
  fireEvent.click(stations.getByRole('button', { name: /Станция 01/ }));
  expect(onChange).toHaveBeenLastCalledWith({
    metro: 'Станция 03',
    metro_walk_minutes: '7',
    metro_transit_minutes: '',
    metro_3: 'Станция 01',
    metro_3_walk_minutes: '',
    metro_3_transit_minutes: '8',
  });
});
