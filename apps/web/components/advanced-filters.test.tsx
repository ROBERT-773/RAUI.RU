import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import AdvancedFilters, { advancedDefinition } from './advanced-filters';
import { describeSearchFilters } from '../lib/saved-search-summary';
import {
  decodeSearchDefinition,
  encodeSearchDefinition,
} from '../lib/search-url-definition';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const floor = { code: 'floor', name: 'Этаж', kind: 'number', options: [] };
const floors = { code: 'floors', name: 'Этажей', kind: 'number', options: [] };
const commercialType = {
  code: 'commercial_property_type',
  name: 'Тип коммерческого помещения',
  kind: 'enum',
  options: ['Офис', 'Склад'],
};
const elevator = {
  code: 'elevator',
  name: 'Лифт',
  kind: 'boolean',
  options: [],
};
function deferredLookups() {
  const replies: {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: () =>
        new Promise((resolve, reject) => replies.push({ resolve, reject })),
    })),
  );
  return replies;
}
test('office floor shortcuts round-trip as ranges, keep the building floor count and restore manual bounds', async () => {
  const replies = deferredLookups();
  const definition = {
    category: 'commercial',
    dealType: 'long_rent' as const,
    attributes: {
      commercial_property_type: 'Офис',
      floor: { min: -1, max: 4 },
      floors: { min: 8 },
    },
  };
  const { container } = render(
    <form>
      <AdvancedFilters
        category="commercial"
        dealDraft="long_rent"
        definition={definition}
      />
    </form>,
  );
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  await act(async () => replies[0]!.resolve([floor, floors, commercialType]));
  const form = container.querySelector('form')!;
  const range = within(screen.getByRole('group', { name: 'Этаж' }));
  const min = range.getByLabelText<HTMLInputElement>('От');
  const max = range.getByLabelText<HTMLInputElement>('До');
  const first = range.getByRole<HTMLInputElement>('checkbox', {
    name: 'Только первый',
  });
  const above = range.getByRole<HTMLInputElement>('checkbox', {
    name: 'Без цоколя и подвала',
  });
  expect(min.value).toBe('-1');
  expect(max.value).toBe('4');
  const fromForm = () =>
    advancedDefinition(new FormData(form), definition.attributes).attributes;
  fireEvent.click(first);
  expect(min.readOnly).toBe(true);
  expect(max.value).toBe('1');
  expect(fromForm()).toEqual({
    commercial_property_type: 'Офис',
    floor: { min: 1, max: 1 },
    floors: { min: 8 },
  });

  fireEvent.click(above);
  expect(first.checked).toBe(false);
  expect(max.value).toBe('');
  const search = { ...definition, attributes: fromForm() ?? {} };
  const restored = decodeSearchDefinition(encodeSearchDefinition(search));
  expect(restored?.attributes?.floor).toEqual({ min: 1 });
  expect(describeSearchFilters(search)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: 'Этаж',
        value: 'Без цоколя и подвала',
        attributes: ['floor'],
      }),
      expect.objectContaining({
        label: 'Этажей в здании',
        value: 'от 8',
        attributes: ['floors'],
      }),
    ]),
  );

  fireEvent.click(above);
  expect(min.readOnly).toBe(false);
  expect(fromForm()?.floor).toEqual({ min: -1, max: 4 });
  fireEvent.change(min, { target: { value: '0' } });
  expect(fromForm()?.floor).toEqual({ min: 0, max: 4 });
  fireEvent.change(screen.getByLabelText('Тип коммерческого помещения'), {
    target: { value: 'Склад' },
  });
  expect(range.queryByRole('checkbox', { name: 'Только первый' })).toBeNull();
  expect(fromForm()?.floor).toEqual({ min: 0, max: 4 });
  act(() => form.reset());
  expect(fromForm()).toEqual(definition.attributes);
});

test('reopens the first-floor choice and preserves an older exact office filter', async () => {
  const replies = deferredLookups();
  const { container, rerender } = render(
    <form>
      <AdvancedFilters
        category="commercial"
        definition={{
          category: 'commercial',
          attributes: {
            commercial_property_type: 'Офис',
            floor: { min: 1, max: 1 },
          },
        }}
      />
    </form>,
  );
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  await act(async () => replies[0]!.resolve([floor, commercialType]));
  const first = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Только первый',
  });
  expect(first.checked).toBe(true);
  fireEvent.click(first);
  expect(
    advancedDefinition(new FormData(container.querySelector('form')!))
      .attributes?.floor,
  ).toBeUndefined();
  rerender(
    <form>
      <AdvancedFilters
        category="commercial"
        definition={{
          category: 'commercial',
          attributes: { commercial_property_type: 'Офис', floor: '0' },
        }}
      />
    </form>,
  );
  expect(screen.getByText('Сохранённое значение: 0.')).toBeTruthy();
  expect(
    advancedDefinition(new FormData(container.querySelector('form')!))
      .attributes?.floor,
  ).toBe('0');
});

test('serialization preserves unrendered attributes and treats blank rendered endpoints as deliberate clears', () => {
  const data = new FormData();
  data.set('attribute:floor:min', '');
  data.set('attribute:floor:max', '8');
  data.set('attribute:elevator:boolean', '');
  expect(
    advancedDefinition(data, {
      floor: { min: 0, max: 8 },
      elevator: false,
      unseen: 'saved',
    }).attributes,
  ).toEqual({ floor: { max: 8 }, unseen: 'saved' });
});
test('advanced serialization leaves room and area clears to the basic range controls', () => {
  expect(
    advancedDefinition(new FormData(), {
      rooms: { min: 2, max: 4 },
      area: { max: 90 },
      unseen: 'saved',
    }).attributes,
  ).toEqual({ unseen: 'saved' });
});
test('room details expose a room layout filter with a searchable value', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => [
        {
          code: 'room_details',
          name: 'Площади комнат',
          kind: 'string',
          options: [],
        },
      ],
    })),
  );
  const { container } = render(
    <form>
      <AdvancedFilters category="apartment" definition={{}} />
    </form>,
  );
  fireEvent.change(await screen.findByLabelText('Планировка комнат'), {
    target: { value: 'Есть проходные' },
  });
  expect(
    advancedDefinition(new FormData(container.querySelector('form')!))
      .attributes,
  ).toEqual({ room_layout: 'Есть проходные' });
  expect(screen.queryByLabelText('Площади комнат')).toBeNull();
});
test('advertises only indexed attributes and excludes purchase conditions from rentals', async () => {
  const replies = deferredLookups();
  const definition = { category: 'apartment' };
  const view = render(
    <AdvancedFilters
      category="apartment"
      definition={definition}
      dealDraft="sale"
    />,
  );
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  await act(async () =>
    replies[0]!.resolve([
      elevator,
      { code: 'mortgage', name: 'Ипотека', kind: 'boolean', options: [] },
      { code: 'window_view', name: 'Вид из окон', kind: 'string', options: [] },
      { code: 'security', name: 'Охрана', kind: 'boolean', options: [] },
    ]),
  );
  expect(screen.getByLabelText('Вид из окон')).toBeTruthy();
  expect(screen.queryByLabelText('Охрана')).toBeNull();
  expect(screen.getByLabelText('Ипотека')).toBeTruthy();
  expect(screen.getByLabelText('Вид продажи')).toBeTruthy();
  expect(screen.queryByLabelText('Предоплата')).toBeNull();
  view.rerender(
    <AdvancedFilters
      category="apartment"
      definition={definition}
      dealDraft="long_rent"
    />,
  );
  expect(screen.queryByLabelText('Ипотека')).toBeNull();
  expect(screen.getByLabelText('Лифт')).toBeTruthy();
  expect(screen.queryByLabelText('Вид продажи')).toBeNull();
  expect(screen.getByLabelText('Предоплата')).toBeTruthy();
});
test('only submits terms applicable to the selected deal', () => {
  const data = new FormData();
  data.set('saleType', 'alternative');
  data.set('prepayment', 'Без предоплаты');
  data.set('dealType', 'sale');
  expect(advancedDefinition(data)).toMatchObject({
    saleType: 'alternative',
    prepayment: undefined,
  });
  data.set('dealType', 'long_rent');
  expect(advancedDefinition(data)).toMatchObject({
    saleType: undefined,
    prepayment: 'Без предоплаты',
  });
  data.set('dealType', 'short_rent');
  expect(advancedDefinition(data)).toMatchObject({
    saleType: undefined,
    prepayment: undefined,
  });
});
test('rental guest filters match only explicit permissions and can be cleared', () => {
  deferredLookups();
  const saved = { allows_pets: true };
  const { container, rerender } = render(
    <form>
      <AdvancedFilters
        category="apartment"
        dealDraft="short_rent"
        definition={{ attributes: saved }}
      />
    </form>,
  );
  const form = container.querySelector('form')!;
  const pets = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Можно с животными',
  });
  expect(pets.checked).toBe(true);
  fireEvent.click(pets);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Можно с детьми' }));
  expect(advancedDefinition(new FormData(form), saved).attributes).toEqual({
    allows_children: true,
  });

  rerender(
    <form>
      <AdvancedFilters category="apartment" dealDraft="sale" definition={{}} />
    </form>,
  );
  expect(screen.queryByRole('checkbox', { name: 'Можно с детьми' })).toBeNull();
});
test('pending lookup exposes status and failed lookup retries without losing saved zero/false values', async () => {
  const replies = deferredLookups();
  const { container } = render(
    <form>
      <AdvancedFilters
        category="apartment"
        definition={{
          category: 'apartment',
          attributes: { floor: { min: 0, max: 8 }, elevator: false },
        }}
      />
    </form>,
  );
  expect(screen.getByRole('status').textContent).toMatch(/Загрузка.*фильтр/);
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  await act(async () => replies[0]!.reject(new Error('unavailable')));
  expect(screen.getByRole('alert').textContent).toMatch(/Не удалось.*фильтр/);
  fireEvent.click(screen.getByRole('button', { name: /Повторить.*фильтр/ }));
  await vi.waitFor(() => expect(replies).toHaveLength(2));
  await act(async () => replies[1]!.resolve([floor, elevator]));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText('От')).toHaveProperty('value', '0');
  expect(screen.getByLabelText('До')).toHaveProperty('value', '8');
  expect(screen.getByLabelText('Лифт')).toHaveProperty('value', 'false');
  expect(
    advancedDefinition(new FormData(container.querySelector('form')!))
      .attributes,
  ).toEqual({ floor: { min: 0, max: 8 }, elevator: false });
});
test('category change immediately removes old controls and ignores obsolete lookup success and failure', async () => {
  const replies = deferredLookups();
  const definition = {
    category: 'apartment',
    attributes: { elevator: false },
  };
  const view = render(
    <AdvancedFilters category="apartment" definition={definition} />,
  );
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  await act(async () => replies[0]!.resolve([elevator]));
  expect(screen.getByLabelText('Лифт')).toHaveProperty('value', 'false');
  fireEvent.change(screen.getByLabelText('Лифт'), {
    target: { value: 'true' },
  });
  view.rerender(<AdvancedFilters category="house" definition={definition} />);
  expect(screen.queryByLabelText('Лифт')).toBeNull();
  await vi.waitFor(() => expect(replies).toHaveLength(2));
  view.rerender(<AdvancedFilters category="land" definition={definition} />);
  await vi.waitFor(() => expect(replies).toHaveLength(3));
  await act(async () => replies[2]!.resolve([floor]));
  await act(async () => replies[1]!.reject(new Error('obsolete')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText('От')).toHaveProperty('value', '');
  view.rerender(<AdvancedFilters category="house" definition={definition} />);
  await vi.waitFor(() => expect(replies).toHaveLength(4));
  view.rerender(<AdvancedFilters category="land" definition={definition} />);
  await vi.waitFor(() => expect(replies).toHaveLength(5));
  expect(screen.queryByLabelText('От')).toBeNull();
  await act(async () => replies[3]!.resolve([elevator]));
  expect(screen.queryByLabelText('Лифт')).toBeNull();
  await act(async () => replies[4]!.resolve([elevator]));
  expect(screen.getByLabelText('Лифт')).toHaveProperty('value', '');
  expect(screen.getByText(/фильтры.*предыдущ.*категории/i)).toBeTruthy();
});
