import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import SearchGeoAreas from './search-geo-areas';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('../lib/client', () => ({ api: lookup }));

const regions = [
  { code: 'moscow', name: 'Москва' },
  { code: 'moscow_oblast', name: 'Московская область' },
  { code: 'leningrad_oblast', name: 'Ленинградская область' },
];

afterEach(() => {
  cleanup();
  lookup.mockReset();
});

function open() {
  const trigger = screen.getByRole('button', { name: 'Регионы и районы' });
  fireEvent.click(trigger);
  return {
    trigger,
    dialog: screen.getByRole('dialog', { name: 'Регионы и районы' }),
  };
}

test('the geographic filter has a visible label before selection and after clearing it', () => {
  const onApply = vi.fn();
  const props = { regions, onApply };
  const { rerender } = render(<SearchGeoAreas {...props} />);
  const trigger = screen.getByRole('button', { name: 'Регионы и районы' });
  expect(trigger.textContent).toBe('Регионы и районы');
  expect(trigger.hasAttribute('aria-describedby')).toBe(false);
  rerender(<SearchGeoAreas {...props} geoAreas={[{ regionCode: 'moscow' }]} />);
  expect(trigger.textContent).toBe('Москва');
  rerender(
    <SearchGeoAreas
      {...props}
      geoAreas={[{ regionCode: 'moscow' }, { regionCode: 'moscow_oblast' }]}
    />,
  );
  expect(trigger.textContent).toBe('2 региона');
  const { dialog } = open();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Сбросить' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));
  expect(onApply).toHaveBeenCalledWith(undefined);
  rerender(<SearchGeoAreas {...props} geoAreas={[]} />);
  expect(trigger.textContent).toBe('Регионы и районы');
  expect(document.activeElement).toBe(trigger);
});

test('a replaced results view restores geographic focus unless another control has focus', () => {
  const restoreFocusRef = { current: false };
  const props = { regions, onApply: vi.fn(), restoreFocusRef };
  const view = (key: number, loaded: boolean) => (
    <>
      <button>Другой фильтр</button>
      {loaded && <SearchGeoAreas key={key} {...props} />}
    </>
  );
  const { rerender } = render(view(1, true));
  const { dialog } = open();
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Москва' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));
  rerender(view(2, false));
  rerender(view(2, true));
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Регионы и районы' }),
  );
  rerender(view(3, false));
  const other = screen.getByRole('button', { name: 'Другой фильтр' });
  other.focus();
  rerender(view(3, true));
  expect(document.activeElement).toBe(other);
});

test('applies whole regions and precise district pairs with the same district name', async () => {
  const onApply = vi.fn();
  const outerSubmit = vi.fn((event) => event.preventDefault());
  render(
    <form onSubmit={outerSubmit}>
      <SearchGeoAreas regions={regions} onApply={onApply} />
    </form>,
  );
  const { trigger, dialog } = open();
  const controls = within(dialog);
  const region = controls.getByRole('searchbox', { name: 'Найти регион' });
  expect(document.activeElement).toBe(region);
  fireEvent.click(controls.getByRole('checkbox', { name: 'Москва' }));
  fireEvent.change(region, { target: { value: 'ленинград' } });
  fireEvent.click(
    controls.getByRole('checkbox', { name: 'Ленинградская область' }),
  );
  const regionForDistricts = controls.getByRole('combobox', {
    name: 'Регион для поиска района',
  });
  expect((regionForDistricts as HTMLSelectElement).value).toBe(
    'leningrad_oblast',
  );
  fireEvent.click(controls.getByRole('button', { name: 'Перейти к районам' }));
  expect(document.activeElement).toBe(
    controls.getByRole('region', { name: 'Районы' }),
  );

  const items = ['Сосновый Бор', 'Кировск'].map((locality) => ({
    regionCode: 'leningrad_oblast',
    locality,
    district: 'Центральный',
  }));
  lookup.mockResolvedValueOnce({ items });
  fireEvent.change(controls.getByRole('searchbox', { name: 'Найти район' }), {
    target: { value: 'Центр' },
  });
  const suggestions = await controls.findByRole('list', {
    name: 'Подсказки районов',
  });
  expect(
    Object.fromEntries(
      new URLSearchParams(lookup.mock.calls[0]?.[0].split('?')[1]),
    ),
  ).toEqual({ kind: 'district', regionCode: 'leningrad_oblast', q: 'Центр' });
  fireEvent.click(
    within(suggestions).getByRole('button', {
      name: 'Центральный, Сосновый Бор',
    }),
  );
  fireEvent.click(
    within(suggestions).getByRole('button', { name: 'Центральный, Кировск' }),
  );
  fireEvent.click(
    controls.getByRole('button', {
      name: 'Убрать район Центральный, Сосновый Бор',
    }),
  );
  expect(
    controls.queryByRole('button', {
      name: 'Убрать район Центральный, Сосновый Бор',
    }),
  ).toBeNull();
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(controls.getByRole('button', { name: 'Применить' }));
  expect(onApply).toHaveBeenCalledWith([
    {
      regionCode: 'leningrad_oblast',
      districts: [{ locality: 'Кировск', district: 'Центральный' }],
    },
    { regionCode: 'moscow' },
  ]);
  expect(outerSubmit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger);
});

test('closing discards changes, removing the last district drops the region, reset applies undefined', () => {
  const onApply = vi.fn();
  render(
    <SearchGeoAreas
      regions={regions}
      onApply={onApply}
      geoAreas={[
        {
          regionCode: 'moscow',
          districts: [{ locality: 'Москва', district: 'Арбат' }],
        },
        {
          regionCode: 'moscow_oblast',
          districts: [{ locality: 'Химки', district: 'Центральный' }],
        },
        { regionCode: 'moscow_oblast' },
      ]}
    />,
  );

  const { trigger, dialog } = open();
  let controls = within(dialog);
  fireEvent.click(controls.getByRole('button', { name: 'Весь регион' }));
  expect(
    controls.queryByRole('button', { name: 'Убрать район Арбат, Москва' }),
  ).toBeNull();
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(onApply).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger);

  controls = within(open().dialog);
  expect(
    controls.getByRole('button', { name: 'Убрать район Арбат, Москва' }),
  ).toBeTruthy();
  fireEvent.change(
    controls.getByRole('combobox', { name: 'Регион для поиска района' }),
    { target: { value: 'moscow_oblast' } },
  );
  expect(
    controls.queryByRole('button', { name: 'Убрать район Центральный, Химки' }),
  ).toBeNull();
  fireEvent.change(
    controls.getByRole('combobox', { name: 'Регион для поиска района' }),
    { target: { value: 'moscow' } },
  );
  fireEvent.click(
    controls.getByRole('button', { name: 'Убрать район Арбат, Москва' }),
  );
  expect(
    (controls.getByRole('checkbox', { name: 'Москва' }) as HTMLInputElement)
      .checked,
  ).toBe(false);
  fireEvent.click(controls.getByRole('button', { name: 'Применить' }));
  expect(onApply).toHaveBeenLastCalledWith([{ regionCode: 'moscow_oblast' }]);

  controls = within(open().dialog);
  fireEvent.click(controls.getByRole('button', { name: 'Сбросить' }));
  expect(onApply).toHaveBeenCalledTimes(1);
  fireEvent.click(controls.getByRole('button', { name: 'Применить' }));
  expect(onApply).toHaveBeenLastCalledWith(undefined);
});

test('lookup ignores stale regions and offers a retry after a transient error', async () => {
  let oldResponse!: (result: {
    items: { regionCode: string; locality: string; district: string }[];
  }) => void;
  lookup
    .mockReturnValueOnce(
      new Promise((resolve) => {
        oldResponse = resolve;
      }),
    )
    .mockRejectedValueOnce(new Error('Network'))
    .mockResolvedValueOnce({
      items: [
        {
          regionCode: 'moscow_oblast',
          locality: 'Химки',
          district: 'Новогорск',
        },
      ],
    });
  render(
    <SearchGeoAreas
      regions={regions}
      onApply={vi.fn()}
      geoAreas={[{ regionCode: 'moscow' }, { regionCode: 'moscow_oblast' }]}
    />,
  );
  const controls = within(open().dialog);
  fireEvent.change(controls.getByRole('searchbox', { name: 'Найти район' }), {
    target: { value: 'Ар' },
  });
  await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
  fireEvent.change(
    controls.getByRole('combobox', { name: 'Регион для поиска района' }),
    { target: { value: 'moscow_oblast' } },
  );
  fireEvent.change(controls.getByRole('searchbox', { name: 'Найти район' }), {
    target: { value: 'Но' },
  });
  await controls.findByText('Подсказки районов недоступны.');
  await act(async () =>
    oldResponse({
      items: [{ regionCode: 'moscow', locality: 'Москва', district: 'Арбат' }],
    }),
  );
  expect(controls.queryByText('Арбат')).toBeNull();
  fireEvent.click(controls.getByRole('button', { name: 'Повторить поиск' }));
  expect(
    await controls.findByRole('button', { name: 'Новогорск, Химки' }),
  ).toBeTruthy();
  expect(lookup).toHaveBeenCalledTimes(3);
});

test('caps the number of regions and exact district pairs without disabling removal', async () => {
  const onApply = vi.fn();
  const limitedRegions = Array.from({ length: 9 }, (_, i) => ({
    code: `region_${i}`,
    name: `Регион ${i}`,
  }));
  const storedDistricts = Array.from({ length: 32 }, (_, i) => ({
    locality: 'Город',
    district: `Район ${i}`,
  }));
  lookup.mockResolvedValueOnce({
    items: [
      { regionCode: 'region_0', locality: 'Город', district: 'Дополнительный' },
    ],
  });
  render(
    <SearchGeoAreas
      regions={limitedRegions}
      onApply={onApply}
      geoAreas={limitedRegions.slice(0, 8).map(({ code }, i) => ({
        regionCode: code,
        ...(i === 0 && { districts: storedDistricts }),
      }))}
    />,
  );
  const controls = within(open().dialog);
  const ninth = controls.getByRole('checkbox', {
    name: 'Регион 8',
  }) as HTMLInputElement;
  expect(ninth.disabled).toBe(true);
  fireEvent.click(controls.getByRole('checkbox', { name: 'Регион 7' }));
  expect(ninth.disabled).toBe(false);
  fireEvent.click(ninth);
  fireEvent.change(
    controls.getByRole('combobox', { name: 'Регион для поиска района' }),
    { target: { value: 'region_0' } },
  );
  fireEvent.change(controls.getByRole('searchbox', { name: 'Найти район' }), {
    target: { value: 'Доп' },
  });
  const extra = (await controls.findByRole('button', {
    name: 'Дополнительный, Город',
  })) as HTMLButtonElement;
  expect(extra.disabled).toBe(true);
  fireEvent.click(
    controls.getByRole('button', { name: 'Убрать район Район 0, Город' }),
  );
  expect(extra.disabled).toBe(false);
  fireEvent.click(extra);
  fireEvent.click(controls.getByRole('button', { name: 'Применить' }));
  const result = onApply.mock.calls[0]?.[0];
  expect(result).toHaveLength(8);
  expect(result[0].districts).toHaveLength(32);
  expect(result[0].districts).toContainEqual({
    locality: 'Город',
    district: 'Дополнительный',
  });
});
