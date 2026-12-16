import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { apartmentRentalAmenities } from '@raui/types/product';
import { attributeIssues } from '../lib/listing-form-validation';
import { listingInputTarget } from './listing-editor-shell';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);

const buildingFields: PropertyField[] = [
  {
    code: 'building_year',
    name: 'Год постройки',
    kind: 'number',
    required: false,
    options: [],
  },
  {
    code: 'ceiling_height',
    name: 'Высота потолков',
    kind: 'number',
    required: false,
    options: [],
  },
];

function BuildingFields({ controlled }: { controlled: boolean }) {
  const [values, setValues] = useState({
    building_year: '2021',
    ceiling_height: '2.75',
  });
  return (
    <form>
      <ListingPropertyFields
        sapphire={controlled}
        category="commercial"
        attributes={values}
        propertyFields={buildingFields}
        commercialType="Офис"
        dirty={false}
        disabled={false}
        {...(controlled && {
          onFieldChange: (code: string, value: string) =>
            setValues((prev) => ({ ...prev, [code]: value })),
        })}
      />
    </form>
  );
}

test.each([true, false])(
  'building metrics keep decimals and recover from invalid text, controlled=%s',
  (controlled) => {
    render(<BuildingFields controlled={controlled} />);
    const year = screen.getByLabelText<HTMLInputElement>('Год постройки');
    const height =
      screen.getByLabelText<HTMLInputElement>('Высота потолков, м');
    const data = () => Object.fromEntries(new FormData(year.form!));
    expect(data()).toMatchObject({
      building_year: '2021',
      ceiling_height: '2.75',
    });
    fireEvent.keyDown(height, { key: 'ArrowUp' });
    expect(data().ceiling_height).toBe('2.85');
    fireEvent.click(
      screen.getByRole('button', { name: /Уменьшить высоту потолков/ }),
    );
    expect(data().ceiling_height).toBe('2.75');
    fireEvent.change(height, { target: { value: '3,1' } });
    expect(data().ceiling_height).toBe('3.1');
    fireEvent.keyDown(height, { key: 'ArrowUp' });
    expect(data().ceiling_height).toBe('3.2');
    fireEvent.change(year, { target: { value: '202' } });
    fireEvent.blur(year);
    expect(year.value).toBe('202');
    expect(year.validity.valid).toBe(false);
    expect(screen.getByRole('alert').textContent).toContain('четырьмя цифрами');
    fireEvent.change(year, { target: { value: '2024' } });
    expect(year.validity.valid).toBe(true);
    fireEvent.change(height, { target: { value: '0' } });
    fireEvent.blur(height);
    expect(height.value).toBe('0');
    expect(screen.getByRole('alert').textContent).toContain('больше нуля');
    fireEvent.change(height, { target: { value: '2.78' } });
    expect(screen.queryByRole('alert')).toBeNull();
    for (const control of [year, height])
      fireEvent.change(control, { target: { value: '' } });
    expect(data()).toMatchObject({ building_year: '', ceiling_height: '' });
    expect(year.form!.checkValidity()).toBe(true);
    if (!controlled) {
      act(() => year.form!.reset());
      expect(data()).toMatchObject({
        building_year: '2021',
        ceiling_height: '2.75',
      });
    }
  },
);

test('only valid building years and positive heights are accepted by the shared validation', () => {
  for (const year of ['202', '1e03', '0000', '20212', '2021.1']) {
    expect(
      attributeIssues(buildingFields, { building_year: year }, false)
        .building_year,
    ).toBeTruthy();
  }
  for (const height of ['0', '-0.25', '2,5,4', '3м', '1e3']) {
    expect(
      attributeIssues(buildingFields, { ceiling_height: height }, false)
        .ceiling_height,
    ).toBeTruthy();
  }
  for (const height of ['2,75', 3.125, '0.1', '']) {
    expect(
      attributeIssues(
        buildingFields,
        { building_year: 1998, ceiling_height: height },
        false,
      ),
    ).toEqual({});
  }
  expect(
    Object.keys(
      attributeIssues(
        buildingFields.map((field) => ({ ...field, required: true })),
        {},
        false,
      ),
    ),
  ).toEqual(['building_year', 'ceiling_height']);
});

test.each(['land', 'commercial', 'house'])(
  'industrial land status is reserved for old land offers only (%s)',
  (category) => {
    const historical = 'Земля промназначения';
    const show = (value: string) => (
      <ListingPropertyFields
        sapphire
        category={category}
        commercialType="Коммерческая земля"
        attributes={{ land_status: value }}
        propertyFields={[
          {
            code: 'land_status',
            name: 'Статус земли',
            kind: 'enum',
            options: ['ИЖС', historical],
            required: false,
          },
        ]}
        dirty={false}
        disabled={false}
        onFieldChange={vi.fn()}
      />
    );
    const { rerender } = render(show(''));
    expect(Boolean(screen.queryByRole('radio', { name: historical }))).toBe(
      category === 'house',
    );
    rerender(show(historical));
    expect(screen.getByRole('radio', { name: historical })).toHaveProperty(
      'checked',
      true,
    );
  },
);

function RoomCounters({
  initial = {},
  category = 'apartment',
  deal,
}: {
  initial?: Record<string, string>;
  category?: string;
  deal?: string;
}) {
  const [values, setValues] = useState(initial);
  const fields: PropertyField[] = [
    {
      code: 'rooms',
      name: 'Комнаты',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'room_details',
      name: 'Планировка',
      kind: 'string',
      required: false,
      options: [],
    },
    {
      code: 'bathroom_area',
      name: 'Площадь санузлов, м²',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'combined_bathrooms',
      name: 'Совмещённые санузлы',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'balcony_count',
      name: 'Балконы',
      kind: 'number',
      required: false,
      options: [],
    },
  ];
  return (
    <form>
      <ListingPropertyFields
        sapphire
        category={category}
        apartmentSteps={category === 'apartment'}
        {...(deal && { deal })}
        attributes={values}
        propertyFields={fields}
        commercialType={undefined}
        disabled={false}
        dirty={false}
        onFieldChange={(code, value) =>
          setValues((old) => ({ ...old, [code]: value }))
        }
      />
    </form>
  );
}

test('long apartment room chips expose only one submitted value and show numeric entry on 6+ only', () => {
  const { container } = render(<RoomCounters deal="long_rent" />);
  const group = within(
    screen.getByRole('group', { name: 'Быстрый выбор количества комнат' }),
  );
  const chip = (name: string) => group.getByRole('button', { name });
  const values = () =>
    new FormData(container.querySelector('form')!).getAll('rooms');
  const exact = () =>
    group.queryByRole('spinbutton', { name: 'Точное количество комнат' });
  expect(exact()).toBeNull();
  expect(values()).toEqual(['']);
  fireEvent.click(chip('Студия'));
  expect(values()).toEqual(['0']);
  expect(exact()).toBeNull();
  for (const n of ['1', '2', '3', '4', '5']) {
    fireEvent.click(chip(n));
    expect(values()).toEqual([n]);
    expect(exact()).toBeNull();
  }
  fireEvent.click(chip('6+'));
  expect(values()).toEqual(['6']);
  expect(document.activeElement).toBe(exact());
  fireEvent.change(exact()!, { target: { value: '7' } });
  expect(values()).toEqual(['7']);
  fireEvent.change(exact()!, { target: { value: '' } });
  expect(values()).toEqual(['']);
  fireEvent.blur(exact()!);
  expect(exact()).toBeNull();
  expect(chip('6+').getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(chip('2'));
  expect(values()).toEqual(['2']);
  expect(exact()).toBeNull();
});

test('long apartment rent keeps exact room counts, reversible studio and blank counters', () => {
  const plan = '[{"area":14,"layout":"isolated"}]';
  render(
    <RoomCounters
      deal="long_rent"
      initial={{ rooms: '7', room_details: plan }}
    />,
  );
  const input = screen.getByRole<HTMLInputElement>('spinbutton', {
    name: 'Точное количество комнат',
  });
  const form = input.form!;
  const data = () => Object.fromEntries(new FormData(form));
  const option = (name: string) => screen.getByRole('button', { name });
  expect(data()).toMatchObject({
    rooms: '7',
    room_details: plan,
    combined_bathrooms: '',
    balcony_count: '',
  });
  expect(screen.getByLabelText('Совмещённые санузлы')).toHaveProperty(
    'placeholder',
    'Не указано',
  );
  expect(screen.getByLabelText('Балконы')).toHaveProperty(
    'placeholder',
    'Не указано',
  );
  expect(option('6+').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(option('6+'));
  expect(data().rooms).toBe('7');
  for (const n of ['1', '2', '3', '4', '5', '6+']) {
    fireEvent.click(option(n));
    expect(data().rooms).toBe(n === '6+' ? '6' : n);
    expect(data().room_details).toBe(plan);
  }
  const exact = screen.getByRole('spinbutton', {
    name: 'Точное количество комнат',
  });
  expect(document.activeElement).toBe(exact);
  fireEvent.change(exact, { target: { value: '1' } });
  fireEvent.change(exact, { target: { value: '12' } });
  expect(data().rooms).toBe('12');
  fireEvent.click(option('Студия'));
  expect(data()).toMatchObject({ rooms: '12', room_details: plan });
  fireEvent.click(option('Оставить комнаты'));
  expect(data().room_details).toBe(plan);
  fireEvent.click(option('Студия'));
  fireEvent.click(option('Выбрать студию'));
  expect(data().rooms).toBe('0');
  expect(data()).not.toHaveProperty('room_details');
  fireEvent.click(option('Студия'));
  expect(data().rooms).toBe('');
});

test.each([true, false])(
  'long apartment primary fields stay visible and optional sections count only visible answers (owner %s)',
  (ownerEditor) => {
    const fields: PropertyField[] = [
      {
        code: 'rooms',
        name: 'Комнаты',
        kind: 'number',
        required: true,
        options: [],
      },
      {
        code: 'area',
        name: 'Площадь',
        kind: 'number',
        required: true,
        options: [],
      },
      {
        code: 'floor',
        name: 'Этаж',
        kind: 'number',
        required: true,
        options: [],
      },
      {
        code: 'floors',
        name: 'Этажей',
        kind: 'number',
        required: true,
        options: [],
      },
      {
        code: 'apartment_layout',
        name: 'Планировка квартиры',
        kind: 'enum',
        required: false,
        options: ['Изолированная', 'Смежная', 'Смешанная', 'Свободная'],
      },
      {
        code: 'room_details',
        name: 'Площади комнат',
        kind: 'string',
        required: false,
        options: [],
      },
      {
        code: 'balcony',
        name: 'Балкон',
        kind: 'boolean',
        required: false,
        options: [],
      },
      {
        code: 'balcony_count',
        name: 'Балконы',
        kind: 'number',
        required: false,
        options: [],
      },
      {
        code: 'accessible_building_entrance',
        name: 'Вход',
        kind: 'boolean',
        required: false,
        options: [],
      },
    ];
    function Form() {
      const [values, setValues] = useState<Record<string, string>>({
        rooms: '2',
        balcony_count: '0',
        accessible_building_entrance: 'false',
      });
      return (
        <form>
          <ListingPropertyFields
            ownerEditor={ownerEditor}
            sapphire
            apartmentSteps
            category="apartment"
            deal="long_rent"
            propertyFields={fields}
            attributes={values}
            commercialType={undefined}
            disabled={false}
            dirty={false}
            onFieldChange={(code, next) =>
              setValues((prev) => ({ ...prev, [code]: next }))
            }
          />
        </form>
      );
    }
    const { container } = render(<Form />);
    const card = container.querySelector(
      '[data-required-card="characteristics"]',
    )!;
    expect(card.querySelectorAll('[data-required-mark]')).toHaveLength(4);
    for (const name of ['area', 'rooms', 'floor', 'floors']) {
      const input = card.querySelector<HTMLInputElement>(
        '[name="' + name + '"]',
      )!;
      expect(input.closest('details')).toBeNull();
      if (name === 'rooms') {
        expect(input.type).toBe('hidden');
        expect(listingInputTarget(input)).toBe(
          screen.getByRole('button', { name: 'Студия' }),
        );
      } else expect(input.required).toBe(true);
    }
    const section = (id: string) =>
      container.querySelector<HTMLDetailsElement>(
        'details[data-section="' + id + '"]',
      )!;
    const badge = (id: string) =>
      section(id).querySelector('summary small')?.textContent;
    expect(section('areas').open).toBe(false);
    expect(badge('areas')).toBe('0/2');
    expect(badge('layout')).toBe('1/1');
    expect(badge('accessibility')).toBe('1/1');
    fireEvent.click(section('areas').querySelector('summary')!);
    fireEvent.click(screen.getByLabelText('Смешанная'));
    expect(badge('areas')).toBe('1/2');
    expect(screen.queryByLabelText('Планировка комнаты 1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Студия' }));
    fireEvent.click(screen.getByRole('button', { name: 'Оставить комнаты' }));
    expect(screen.getByLabelText('Смешанная')).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('button', { name: 'Студия' }));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать студию' }));
    expect(section('areas')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(screen.getByLabelText('Смешанная')).toHaveProperty('checked', false);
    fireEvent.change(screen.getByLabelText('Планировка комнаты 1'), {
      target: { value: 'isolated' },
    });
    expect(screen.queryByLabelText('Смешанная')).toBeNull();
    expect(badge('areas')).toBe('1/1');
  },
);

test('long apartment amenities retain their own values when sections collapse and reload', () => {
  const fields: PropertyField[] = Object.entries(apartmentRentalAmenities).map(
    ([code, name]) => ({
      code,
      name,
      kind: 'boolean',
      required: false,
      options: [],
    }),
  );
  const sections = {
    building: ['ramp', 'garbage_chute', 'barrier', 'car_free_yard'],
    layout: ['bathtub', 'shower'],
    amenities: ['landline'],
  };
  const values = Object.fromEntries(fields.map(({ code }) => [code, true]));
  const renderFields = (deal: string, attributes: Record<string, boolean>) => (
    <form key={deal}>
      <ListingPropertyFields
        ownerEditor
        sapphire
        category="apartment"
        deal={deal}
        attributes={attributes}
        propertyFields={fields}
        commercialType={undefined}
        disabled={false}
        dirty={false}
      />
    </form>
  );
  const { container, rerender } = render(renderFields('long_rent', {}));
  const saved = () => new FormData(container.querySelector('form')!);
  for (const [section, codes] of Object.entries(sections)) {
    const panel = container.querySelector<HTMLDetailsElement>(
      'details[data-section="' + section + '"]',
    )!;
    fireEvent.click(panel.querySelector('summary')!);
    for (const code of codes) {
      const field = fields.find((f) => f.code === code)!;
      const checkbox = within(panel).getByRole('checkbox', {
        name: field.name,
      });
      expect(saved().get(code)).toBe('');
      fireEvent.click(checkbox);
    }
    fireEvent.click(panel.querySelector('summary')!);
  }
  for (const { code } of fields) expect(saved().get(code)).toBe('true');
  for (const deal of ['sale', 'short_rent']) {
    rerender(renderFields(deal, values));
    for (const { code } of fields) expect(saved().has(code)).toBe(false);
  }
  rerender(renderFields('long_rent', values));
  for (const { code, name } of fields) {
    expect(screen.getByLabelText(name)).toHaveProperty('checked', true);
    expect(saved().get(code)).toBe('true');
  }
});

test('a studio is zero rooms, distinct from an empty count and reversible without losing the bathroom', () => {
  const { container } = render(
    <RoomCounters initial={{ bathroom_area: '4.5' }} />,
  );
  const data = () => new FormData(container.querySelector('form')!);
  const group = within(
    screen.getByRole('group', { name: 'Быстрый выбор количества комнат' }),
  );
  const pick = (name: string) => group.getByRole('button', { name });
  const studio = pick('Студия');
  expect(data().get('rooms')).toBe('');
  expect(studio.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(studio);
  expect(data().get('rooms')).toBe('0');
  expect(data().getAll('bathroom_area')).toEqual(['4.5']);
  expect(studio.getAttribute('aria-pressed')).toBe('true');
  expect(group.queryByRole('spinbutton')).toBeNull();
  expect(screen.queryByText('Площади и планировка комнат')).toBeNull();
  fireEvent.click(pick('1'));
  expect(data().get('rooms')).toBe('1');
  expect(screen.getByLabelText('Площадь комнаты 1, м²')).toBeTruthy();
  fireEvent.click(pick('2'));
  expect(screen.getByLabelText('Площадь комнаты 2, м²')).toBeTruthy();
  fireEvent.click(pick('2'));
  expect(data().get('rooms')).toBe('');
  expect(data().getAll('bathroom_area')).toEqual(['4.5']);
  fireEvent.click(studio);
  expect(data().get('rooms')).toBe('0');
  fireEvent.click(studio);
  expect(data().get('rooms')).toBe('');
});

test('choosing a studio protects any saved room layout until the author confirms', () => {
  const layout = '[{"area":14,"layout":"isolated"}]';
  const { container } = render(
    <RoomCounters initial={{ rooms: '1', room_details: layout }} />,
  );
  const data = () =>
    Object.fromEntries(new FormData(container.querySelector('form')!));
  fireEvent.click(screen.getByRole('button', { name: 'Студия' }));
  fireEvent.click(screen.getByRole('button', { name: 'Оставить комнаты' }));
  expect(data()).toMatchObject({ rooms: '1', room_details: layout });
  fireEvent.click(screen.getByRole('button', { name: 'Студия' }));
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать студию' }));
  expect(data().rooms).toBe('0');
  expect(data().room_details).toBeUndefined();
  fireEvent.click(
    within(
      screen.getByRole('group', { name: 'Быстрый выбор количества комнат' }),
    ).getByRole('button', { name: '1' }),
  );
  expect(data().room_details).toBe('');
});

test.each([
  ['Совмещённые санузлы', 'combined_bathrooms'],
  ['Балконы', 'balcony_count'],
])(
  'the Sapphire counter for %s can be cleared after specifying zero',
  (label, key) => {
    render(<RoomCounters />);
    const field = screen.getByLabelText<HTMLInputElement>(label);
    const data = () => new FormData(field.form!).get(key);
    expect(data()).toBe('');
    fireEvent.click(
      screen.getByRole('button', { name: 'Увеличить — ' + label }),
    );
    expect(data()).toBe('1');
    fireEvent.click(
      screen.getByRole('button', { name: 'Уменьшить — ' + label }),
    );
    expect(data()).toBe('0');
    fireEvent.click(
      screen.getByRole('button', { name: 'Сбросить — ' + label }),
    );
    expect(data()).toBe('');
  },
);

test.each([
  'house',
  'townhouse',
  'apartment',
  'secondary',
  'new_build',
  'aparthotel',
])(
  'room choices for %s have a single submitted value and support a saved exact count',
  (category) => {
    const { container } = render(
      <RoomCounters category={category} initial={{ rooms: '12' }} />,
    );
    const group = within(
      screen.getByRole('group', { name: 'Быстрый выбор количества комнат' }),
    );
    const data = () =>
      new FormData(container.querySelector('form')!).getAll('rooms');
    const studio = group.queryByRole('button', { name: 'Студия' });
    expect(Boolean(studio)).toBe(!['house', 'townhouse'].includes(category));
    expect(data()).toEqual(['12']);
    expect(group.getByRole<HTMLInputElement>('spinbutton').value).toBe('12');
    for (const name of ['1', '2', '3', '4', '5']) {
      fireEvent.click(group.getByRole('button', { name }));
      expect(data()).toEqual([name]);
      expect(group.queryByRole('spinbutton')).toBeNull();
    }
    fireEvent.click(group.getByRole('button', { name: '5' }));
    expect(data()).toEqual(['']);
    fireEvent.click(group.getByRole('button', { name: '6+' }));
    expect(data()).toEqual(['6']);
    expect(group.getByRole<HTMLInputElement>('spinbutton').min).toBe('6');
  },
);

const metricFields: PropertyField[] = [
  { code: 'floor', name: 'Этаж', kind: 'number', required: false, options: [] },
  {
    code: 'floors',
    name: 'Этажей',
    kind: 'number',
    required: false,
    options: [],
  },
  {
    code: 'kitchen_area',
    name: 'Кухня, м²',
    kind: 'number',
    required: false,
    options: [],
  },
];

function Metrics({
  initial = {},
  addressCount,
  sapphire = true,
}: {
  initial?: Record<string, string>;
  addressCount?: string;
  sapphire?: boolean;
}) {
  const [values, setValues] = useState(initial);
  const [source, setSource] = useState(addressCount);
  return (
    <form>
      <ListingPropertyFields
        apartmentSteps
        sapphire={sapphire}
        autofilledFloors={source}
        category="apartment"
        attributes={values}
        propertyFields={metricFields}
        commercialType={undefined}
        dirty={false}
        disabled={false}
        onFieldChange={(code, value) => {
          setValues((current) => ({ ...current, [code]: value }));
          if (code === 'floors') setSource(undefined);
        }}
      />
    </form>
  );
}

function floorInputs() {
  const floor = screen.getByLabelText<HTMLInputElement>('Этаж');
  const floors = screen.getByLabelText<HTMLInputElement>('Этажей');
  const paste = (text: string) =>
    fireEvent.paste(floor, { clipboardData: { getData: () => text } });
  const data = () => Object.fromEntries(new FormData(floor.form!));
  return { floor, floors, paste, data };
}

test('standalone floor controls preserve empty fields, basement, ground and keyboard entry', () => {
  render(<Metrics />);
  const { floor, floors, data } = floorInputs();
  expect(data()).toMatchObject({ floor: '', floors: '' });
  expect(screen.getAllByRole('button', { name: /этаж/i })).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: 'Этаж ниже' }));
  expect(data()).toMatchObject({ floor: '-1', floors: '' });
  fireEvent.keyDown(floor, { key: 'ArrowUp' });
  expect(data().floor).toBe('0');
  fireEvent.keyDown(floors, { key: 'ArrowUp' });
  fireEvent.keyDown(floors, { key: 'ArrowDown' });
  expect(data().floors).toBe('1');
  fireEvent.click(screen.getByRole('button', { name: 'Этаж выше' }));
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Этаж выше' })
      .disabled,
  ).toBe(true);
  fireEvent.keyDown(floor, { key: 'ArrowUp' });
  expect(data().floor).toBe('1');
  fireEvent.change(floor, { target: { value: '8' } });
  expect(floor.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByRole('alert').textContent).toContain('Этаж не может');
  fireEvent.change(floors, { target: { value: '9' } });
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(floor, { target: { value: '' } });
  expect(data()).toMatchObject({ floor: '', floors: '9' });
  fireEvent.change(floors, { target: { value: '0' } });
  expect(floors.checkValidity()).toBe(false);
  expect(screen.getByRole('alert').textContent).toContain('положительным');
});

test('floor shortcuts use the current count without inventing or overwriting it', () => {
  render(<Metrics />);
  const { floor, floors, data } = floorInputs();
  const first = screen.getByRole('button', { name: 'Первый' });
  const last = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Последний',
  });
  expect(last.disabled).toBe(true);
  fireEvent.click(first);
  expect(data()).toMatchObject({ floor: '1', floors: '' });
  expect(first.getAttribute('aria-pressed')).toBe('true');
  for (const value of ['0', '-1', '3.5']) {
    fireEvent.change(floors, { target: { value } });
    expect(last.disabled).toBe(true);
  }
  fireEvent.change(floors, { target: { value: '17' } });
  expect(last.disabled).toBe(false);
  fireEvent.click(last);
  expect(data()).toMatchObject({ floor: '17', floors: '17' });
  expect(last.getAttribute('aria-pressed')).toBe('true');
  expect(first.getAttribute('aria-pressed')).toBe('false');
  fireEvent.change(floors, { target: { value: '19' } });
  expect(floor.value).toBe('17');
  expect(last.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(last);
  expect(floor.value).toBe('19');
  fireEvent.change(floor, { target: { value: '5' } });
  expect(last.getAttribute('aria-pressed')).toBe('false');
  fireEvent.change(floors, { target: { value: '' } });
  expect(last.disabled).toBe(true);
  expect(floor.value).toBe('5');
});

test('floor shortcuts keep the address source and clear pending pasted values', () => {
  render(<Metrics initial={{ floors: '9' }} addressCount="9" />);
  const { paste, data, floors } = floorInputs();
  fireEvent.click(screen.getByRole('button', { name: 'Последний' }));
  expect(data()).toMatchObject({ floor: '9', floors: '9' });
  expect(screen.getByText(/Этажность из адреса/)).toBeTruthy();
  fireEvent.change(floors, { target: { value: '15' } });
  paste('4/6');
  expect(screen.getByRole('button', { name: 'Заменить' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Первый' }));
  expect(screen.queryByRole('button', { name: 'Заменить' })).toBeNull();
  expect(data()).toMatchObject({ floor: '1', floors: '15' });
});

test('a pasted floor pair can replace an address hint but needs consent to change a manual count', () => {
  render(<Metrics initial={{ floors: '9' }} addressCount="9" />);
  const { paste, data, floors } = floorInputs();
  paste(' 0 / 9 ');
  expect(screen.getByText(/Этажность из адреса/)).toBeTruthy();
  paste('11/17');
  expect(data()).toMatchObject({ floor: '11', floors: '17' });
  expect(screen.queryByText(/Этажность из адреса/)).toBeNull();
  fireEvent.change(floors, { target: { value: '15' } });
  paste('−1 / 19');
  expect(data()).toMatchObject({ floor: '11', floors: '15' });
  fireEvent.click(screen.getByRole('button', { name: 'Оставить' }));
  expect(data()).toMatchObject({ floor: '11', floors: '15' });
  paste('-1/19');
  fireEvent.click(screen.getByRole('button', { name: 'Заменить' }));
  expect(data()).toMatchObject({ floor: '-1', floors: '19' });
  paste('11/17');
  fireEvent.keyDown(floors, { key: 'ArrowDown' });
  expect(screen.queryByRole('button', { name: 'Заменить' })).toBeNull();
  paste('12/8');
  expect(screen.getByRole('alert').textContent).toContain('Проверьте');
  expect(data()).toMatchObject({ floor: '-1', floors: '18' });
});

test('standalone kitchen displays the local decimal separator and regular editors keep native inputs', () => {
  const { rerender } = render(<Metrics />);
  const kitchen = screen.getByLabelText<HTMLInputElement>('Кухня, м²');
  fireEvent.change(kitchen, { target: { value: '12,5 м²' } });
  expect(kitchen.value).toBe('12,5');
  rerender(<Metrics sapphire={false} />);
  expect(screen.getByLabelText<HTMLInputElement>('Кухня, м²').value).toBe(
    '12.5',
  );
  expect(screen.queryByRole('button', { name: 'Этаж ниже' })).toBeNull();
  expect(floorInputs().floor.step).toBe('any');
});

function PlotMeasures({
  category,
  changed,
}: {
  category: 'land' | 'house' | 'townhouse';
  changed: (code: string, value: string) => void;
}) {
  const [values, setValues] = useState({
    area: category === 'land' ? '750' : '120',
    land_area: '750',
    highway_distance: '7.25',
  });
  const fields: PropertyField[] = [
    {
      code: 'area',
      name: category === 'land' ? 'Площадь участка, м²' : 'Площадь дома, м²',
      kind: 'number',
      required: true,
      options: [],
    },
    {
      code: 'highway_distance',
      name: 'До шоссе, км',
      kind: 'number',
      required: false,
      options: [],
    },
  ];
  if (category !== 'land')
    fields.push({
      code: 'land_area',
      name: 'Площадь участка, м²',
      kind: 'number',
      required: false,
      options: [],
    });
  return (
    <form>
      <ListingPropertyFields
        sapphire
        category={category}
        propertyFields={fields}
        attributes={values}
        commercialType={undefined}
        dirty={false}
        disabled={false}
        onFieldChange={(code, value) => {
          setValues((current) => ({ ...current, [code]: value }));
          changed(code, value);
        }}
      />
    </form>
  );
}

test.each(['house', 'townhouse', 'land'] as const)(
  'standalone %s measurements retain names and save square metres and kilometres',
  (category) => {
    const changed = vi.fn();
    render(<PlotMeasures category={category} changed={changed} />);
    const road = screen.getByText('Дорога и доступ').closest('details')!;
    expect(road.open).toBe(false);
    fireEvent.click(screen.getByText('Дорога и доступ'));
    const distance = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'До шоссе, км',
    });
    expect(distance.inputMode).toBe('decimal');
    expect(distance.value).toBe('7,25');
    expect(
      distance.parentElement?.querySelector(
        '[aria-hidden="true"][data-unit="км"]',
      ),
    ).toBeTruthy();
    fireEvent.change(distance, { target: { value: '2,05 км' } });
    expect(changed).toHaveBeenLastCalledWith('highway_distance', '2.05');
    fireEvent.change(distance, { target: { value: '-1' } });
    expect(distance.checkValidity()).toBe(false);
    fireEvent.change(distance, { target: { value: '0' } });
    expect(distance.checkValidity()).toBe(true);
    expect(changed).toHaveBeenLastCalledWith('highway_distance', '0');
    fireEvent.change(distance, { target: { value: '' } });
    expect(changed).toHaveBeenLastCalledWith('highway_distance', '');

    const plotCode = category === 'land' ? 'area' : 'land_area';
    const plot = screen.getByLabelText<HTMLInputElement>(/Площадь участка, м²/);
    expect(plot.value).toBe('750');
    expect(plot.required).toBe(category === 'land');
    expect(plot.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Ввести в сотках' }));
    const sotkas = screen.getByLabelText<HTMLInputElement>(
      /Площадь участка, сотки/,
    );
    expect(sotkas.value).toBe('7,5');
    for (const value of ['7', '7,', '7,0', '7,0525']) {
      fireEvent.change(sotkas, { target: { value } });
      expect(sotkas.value).toBe(value);
    }
    expect(changed).toHaveBeenLastCalledWith(plotCode, '705.25');
    expect(new FormData(sotkas.form!).getAll(plotCode)).toEqual(['705.25']);
    fireEvent.change(sotkas, { target: { value: '0.00001' } });
    expect(sotkas.checkValidity()).toBe(false);
    fireEvent.change(sotkas, { target: { value: '0.0001 сот.' } });
    expect(sotkas.checkValidity()).toBe(true);
    expect(changed).toHaveBeenLastCalledWith(plotCode, '0.01');
    fireEvent.click(screen.getByRole('button', { name: 'Ввести в м²' }));
    expect(screen.getByLabelText(/Площадь участка, м²/)).toHaveProperty(
      'value',
      '0,01',
    );
    if (category !== 'land')
      expect(screen.getByLabelText('Площадь дома, м² *')).toHaveProperty(
        'value',
        '120',
      );
  },
);

test('a saved apartment form keeps independent accessibility answers in its normal form data', () => {
  const { container } = render(
    <form>
      <ListingPropertyFields
        apartmentSteps
        category="apartment"
        attributes={{
          accessible_building_entrance: false,
          bathroom_door_width: 'cm_62_64',
        }}
        propertyFields={[
          {
            code: 'accessible_building_entrance',
            name: 'Безбарьерный вход в подъезд',
            kind: 'boolean',
            options: [],
            required: false,
          },
          {
            code: 'accessible_unit_entrance',
            name: 'Безбарьерный вход в квартиру',
            kind: 'boolean',
            options: [],
            required: false,
          },
          {
            code: 'bathroom_door_width',
            name: 'Двери ванной и санузла',
            kind: 'enum',
            options: ['cm_62_64', 'cm_65_69', 'cm_70_79', 'cm_80_plus'],
            required: false,
          },
        ]}
        commercialType={undefined}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  const section = within(
    screen.getByRole('group', { name: 'Доступная среда' }),
  );
  expect(section.getByRole('group', { name: 'Вход' })).toBeTruthy();
  expect(section.getByRole('option', { name: '62–64 см' })).toBeTruthy();
  const data = new FormData(container.querySelector('form')!);
  expect(data.getAll('accessible_building_entrance')).toEqual(['false']);
  expect(data.getAll('accessible_unit_entrance')).toEqual(['']);
  expect(data.getAll('bathroom_door_width')).toEqual(['cm_62_64']);
});

test('commercial publication exposes shared furniture and explicit parking with the office fields', () => {
  const { container } = render(
    <form>
      <ListingPropertyFields
        category="commercial"
        attributes={{
          commercial_building_use: 'office_building',
          commercial_access: 'open',
          commercial_has_parking: false,
          furniture: false,
          commercial_finish: 'С отделкой',
        }}
        propertyFields={[
          {
            code: 'commercial_building_use',
            name: 'Назначение здания',
            kind: 'enum',
            options: ['business_center', 'office_building'],
            required: false,
          },
          {
            code: 'commercial_access',
            name: 'Доступ',
            kind: 'enum',
            options: ['open', 'passes'],
            required: false,
          },
          {
            code: 'commercial_has_parking',
            name: 'Парковка на объекте',
            kind: 'boolean',
            options: [],
            required: false,
          },
          {
            code: 'furniture',
            name: 'Мебель',
            kind: 'boolean',
            options: [],
            required: false,
          },
          {
            code: 'commercial_finish',
            name: 'Отделка помещения',
            kind: 'enum',
            options: ['С отделкой', 'Офисная отделка'],
            required: false,
          },
        ]}
        commercialType="Офис"
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  expect(screen.getByRole('radio', { name: 'Офисное здание' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByRole('radio', { name: 'Открытый' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByRole('radio', { name: 'С отделкой' })).toHaveProperty(
    'checked',
    true,
  );
  expect(
    Object.fromEntries(new FormData(container.querySelector('form')!)),
  ).toMatchObject({
    commercial_building_use: 'office_building',
    commercial_access: 'open',
    commercial_has_parking: 'false',
    furniture: 'false',
    commercial_finish: 'С отделкой',
  });
});

test('commercial infrastructure keeps independent positive, negative and unspecified form values', () => {
  const onFieldChange = vi.fn();
  const { container } = render(
    <form>
      <ListingPropertyFields
        category="commercial"
        commercialType="Офис"
        attributes={{ commercial_has_cafe: true, commercial_has_park: false }}
        propertyFields={[
          { code: 'commercial_has_cafe', name: 'Кафе' },
          { code: 'commercial_has_park', name: 'Парк' },
          { code: 'commercial_has_atm', name: 'Банкомат' },
        ].map((field) => ({
          ...field,
          kind: 'boolean',
          options: [],
          required: false,
        }))}
        disabled={false}
        dirty={false}
        onFieldChange={onFieldChange}
      />
    </form>,
  );
  const summary = screen.getByText('Инфраструктура', { selector: 'summary' });
  fireEvent.click(summary);
  const data = new FormData(container.querySelector('form')!);
  expect(data.getAll('commercial_has_cafe')).toEqual(['true']);
  expect(data.getAll('commercial_has_park')).toEqual(['false']);
  expect(data.getAll('commercial_has_atm')).toEqual(['']);
  fireEvent.change(screen.getByLabelText('Банкомат'), {
    target: { value: 'true' },
  });
  expect(onFieldChange).toHaveBeenCalledWith('commercial_has_atm', 'true');
});

test('country house listing form keeps false amenities and uses localized house use', () => {
  const { container } = render(
    <form>
      <ListingPropertyFields
        category="house"
        attributes={{
          country_house_use: 'seasonal',
          bathhouse: true,
          swimming_pool: false,
          terrace: true,
        }}
        propertyFields={[
          {
            code: 'country_house_use',
            name: 'Назначение дома',
            kind: 'enum',
            options: ['seasonal', 'permanent'],
            required: false,
          },
          ...[
            ['bathhouse', 'Баня'],
            ['swimming_pool', 'Бассейн'],
            ['terrace', 'Терраса'],
          ].map(([code, name]) => ({
            code: code!,
            name: name!,
            kind: 'boolean' as const,
            options: [],
            required: false,
          })),
        ]}
        commercialType={undefined}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  expect(
    screen.getByRole('radio', { name: 'Сезонное проживание' }),
  ).toHaveProperty('checked', true);
  const pool = within(screen.getByRole('group', { name: 'Бассейн' }));
  expect(pool.getByRole('radio', { name: 'Нет' })).toHaveProperty(
    'checked',
    true,
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Постоянное проживание' }));
  expect(
    Object.fromEntries(new FormData(container.querySelector('form')!)),
  ).toMatchObject({
    country_house_use: 'permanent',
    bathhouse: 'true',
    swimming_pool: 'false',
    terrace: 'true',
  });
});

test('new build property controls restore contract, handover and finish without reusing existing house or renovation fields', () => {
  const fields: PropertyField[] = [
    {
      code: 'new_build_completion_status',
      name: 'Статус сдачи',
      kind: 'enum',
      required: false,
      options: ['under_construction', 'completed'],
    },
    {
      code: 'new_build_completion_year',
      name: 'Плановый год сдачи',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'new_build_completion_quarter',
      name: 'Плановый квартал сдачи',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'new_build_finish',
      name: 'Отделка новостройки',
      kind: 'enum',
      required: false,
      options: ['none', 'pre_fine', 'fine', 'fine_with_furniture'],
    },
    {
      code: 'new_build_sale_contract',
      name: 'Вид договора',
      kind: 'enum',
      required: false,
      options: [
        'participation',
        'housing_cooperative',
        'assignment',
        'preliminary',
        'investment',
      ],
    },
    {
      code: 'building_year',
      name: 'Год постройки',
      kind: 'number',
      required: false,
      options: [],
    },
    {
      code: 'renovation',
      name: 'Ремонт',
      kind: 'enum',
      required: false,
      options: ['Косметический'],
    },
  ];
  const attributes = {
    building_year: '2021',
    renovation: 'Косметический',
    new_build_completion_status: 'under_construction',
    new_build_completion_year: '2027',
    new_build_completion_quarter: '2',
    new_build_finish: 'pre_fine',
    new_build_sale_contract: 'housing_cooperative',
  };
  const { container } = render(
    <form>
      <ListingPropertyFields
        category="new_build"
        apartmentSteps
        attributes={attributes}
        propertyFields={fields}
        commercialType={undefined}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  expect(screen.getByRole('radio', { name: 'Строится' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByRole('radio', { name: 'Договор ЖСК' })).toHaveProperty(
    'checked',
    true,
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Переуступка' }));
  expect(screen.getByRole('radio', { name: 'Предчистовая' })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByLabelText('Плановый год сдачи')).toHaveProperty(
    'value',
    '2027',
  );
  expect(screen.getByLabelText('Плановый квартал сдачи')).toHaveProperty(
    'value',
    '2',
  );
  expect(screen.getByLabelText('Год постройки')).toHaveProperty(
    'value',
    '2021',
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Сдан' }));
  expect(
    Object.fromEntries(new FormData(container.querySelector('form')!)),
  ).toMatchObject({
    ...attributes,
    new_build_completion_status: 'completed',
    new_build_sale_contract: 'assignment',
  });
  expect(
    attributeIssues(
      fields,
      { ...attributes, new_build_completion_year: '' },
      false,
    ),
  ).toEqual({
    new_build_completion_year: 'Укажите год сдачи для выбранного квартала.',
  });
  expect(
    attributeIssues(
      fields,
      {
        ...attributes,
        new_build_completion_year: '2201',
        new_build_completion_quarter: '5',
      },
      false,
    ),
  ).toEqual({
    new_build_completion_year: 'Укажите год сдачи от 1900 до 2200.',
    new_build_completion_quarter: 'Укажите квартал с 1 по 4.',
  });
});

const bathroomFields: PropertyField[] = [
  {
    code: 'bathroom',
    name: 'Санузел',
    kind: 'string',
    required: false,
    options: [],
  },
  {
    code: 'combined_bathrooms',
    name: 'Совмещённые санузлы',
    kind: 'number',
    required: false,
    options: [],
  },
  {
    code: 'separate_bathrooms',
    name: 'Раздельные санузлы',
    kind: 'number',
    required: false,
    options: [],
  },
];

test.each(['apartment', 'secondary', 'new_build'])(
  'an apartment edit keeps both exact bathroom counts and the legacy value (%s)',
  (category) => {
    const onChange = vi.fn();
    const { container } = render(
      <form
        onChange={(event) => {
          const input: EventTarget = event.target;
          if (input instanceof HTMLInputElement)
            onChange(input.name, input.value);
        }}
      >
        <ListingPropertyFields
          category={category}
          apartmentSteps
          attributes={{ bathroom: 'Более одного', combined_bathrooms: 2 }}
          propertyFields={bathroomFields}
          commercialType={undefined}
          dirty
          disabled={false}
        />
      </form>,
    );
    const form = container.querySelector('form')!;
    const group = within(screen.getByRole('group', { name: 'Санузел' }));
    expect(group.queryByRole('radio', { name: 'Более одного' })).toBeNull();
    expect(new FormData(form).get('bathroom')).toBe('Более одного');
    expect(new FormData(form).get('combined_bathrooms')).toBe('2');
    expect(new FormData(form).get('separate_bathrooms')).toBe('');
    fireEvent.click(
      group.getByRole('button', { name: 'Уменьшить — Раздельные санузлы' }),
    );
    expect(new FormData(form).get('separate_bathrooms')).toBe('0');
    fireEvent.click(
      group.getByRole('button', { name: 'Увеличить — Совмещённые санузлы' }),
    );
    expect(new FormData(form).get('combined_bathrooms')).toBe('3');
    expect(onChange.mock.calls).toEqual([
      ['separate_bathrooms', '0'],
      ['combined_bathrooms', '3'],
    ]);
    fireEvent.click(
      group.getByRole('button', { name: 'Сбросить — Совмещённые санузлы' }),
    );
    expect(new FormData(form).get('combined_bathrooms')).toBe('');
    expect(onChange).toHaveBeenLastCalledWith('combined_bathrooms', '');
    fireEvent.click(
      screen.getByRole('button', { name: 'Отменить правки характеристик' }),
    );
    expect(new FormData(form).get('combined_bathrooms')).toBe('2');
    expect(new FormData(form).get('separate_bathrooms')).toBe('');
    expect(new FormData(form).get('bathroom')).toBe('Более одного');
  },
);

test('the controlled apartment wizard changes only the chosen exact count', () => {
  const changed = vi.fn();
  function Fields() {
    const [attributes, setAttributes] = useState<Record<string, unknown>>({
      bathroom: 'Более одного',
    });
    return (
      <ListingPropertyFields
        category="apartment"
        apartmentSteps
        attributes={attributes}
        propertyFields={bathroomFields}
        commercialType={undefined}
        dirty={false}
        disabled={false}
        onFieldChange={(code, value) => {
          changed(code, value);
          setAttributes((previous) => ({ ...previous, [code]: value }));
        }}
      />
    );
  }
  render(<Fields />);
  const group = within(screen.getByRole('group', { name: 'Санузел' }));
  const decrease = group.getByRole<HTMLButtonElement>('button', {
    name: 'Уменьшить — Совмещённые санузлы',
  });
  fireEvent.click(
    group.getByRole('button', { name: 'Увеличить — Совмещённые санузлы' }),
  );
  fireEvent.click(decrease);
  expect(decrease.disabled).toBe(true);
  expect(changed.mock.calls).toEqual([
    ['combined_bathrooms', '1'],
    ['combined_bathrooms', '0'],
  ]);
  expect(
    group.getByRole<HTMLInputElement>('spinbutton', {
      name: 'Раздельные санузлы',
    }).value,
  ).toBe('');
});

test('the generic editor keeps its legacy bathroom choices and number inputs', () => {
  render(
    <ListingPropertyFields
      category="apartment"
      attributes={{ bathroom: 'Более одного', combined_bathrooms: 2 }}
      propertyFields={bathroomFields}
      commercialType={undefined}
      dirty={false}
      disabled={false}
    />,
  );
  expect(
    screen.getByRole<HTMLInputElement>('radio', { name: 'Более одного' })
      .checked,
  ).toBe(true);
  expect(
    screen.getByRole<HTMLInputElement>('spinbutton', {
      name: 'Совмещённые санузлы',
    }).value,
  ).toBe('2');
  expect(
    screen.queryByRole('button', { name: 'Увеличить — Совмещённые санузлы' }),
  ).toBeNull();
});

test('balcony and loggia counts distinguish unknown from zero and keep legacy presence', () => {
  const { container } = render(
    <form>
      <ListingPropertyFields
        category="secondary"
        apartmentSteps
        attributes={{ balcony: true, loggia_count: 2 }}
        propertyFields={[
          {
            code: 'balcony',
            name: 'Балкон',
            kind: 'boolean',
            required: false,
            options: [],
          },
          {
            code: 'loggia',
            name: 'Лоджия',
            kind: 'boolean',
            required: false,
            options: [],
          },
          {
            code: 'balcony_count',
            name: 'Количество балконов',
            kind: 'number',
            required: false,
            options: [],
          },
          {
            code: 'loggia_count',
            name: 'Количество лоджий',
            kind: 'number',
            required: false,
            options: [],
          },
        ]}
        commercialType={undefined}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  const group = within(screen.getByRole('group', { name: 'Балконы и лоджии' }));
  const form = container.querySelector('form')!;
  expect(new FormData(form).get('balcony')).toBe('true');
  expect(new FormData(form).get('balcony_count')).toBe('');
  expect(new FormData(form).get('loggia_count')).toBe('2');
  fireEvent.click(
    group.getByRole('button', { name: 'Уменьшить — Количество балконов' }),
  );
  expect(new FormData(form).get('balcony_count')).toBe('0');
  expect(new FormData(form).get('loggia_count')).toBe('2');
  fireEvent.click(
    group.getByRole('button', { name: 'Сбросить — Количество балконов' }),
  );
  expect(new FormData(form).get('balcony_count')).toBe('');
  expect(new FormData(form).get('balcony')).toBe('true');
});

test('optional amenities start unselected and send only a selected parameter', () => {
  const { container } = render(
    <form>
      <ListingPropertyFields
        category="apartment"
        attributes={{}}
        propertyFields={[
          {
            code: 'dishwasher',
            name: 'Посудомоечная машина',
            kind: 'boolean',
            required: false,
            options: [],
          },
        ]}
        commercialType={undefined}
        dirty={false}
        disabled={false}
      />
    </form>,
  );
  const form = container.querySelector('form')!;
  const amenity = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Посудомоечная машина',
  });
  expect(amenity.checked).toBe(false);
  expect(new FormData(form).get('dishwasher')).toBe('');
  fireEvent.click(amenity);
  expect(new FormData(form).get('dishwasher')).toBe('true');
  fireEvent.click(amenity);
  expect(new FormData(form).get('dishwasher')).toBe('');
});

test('switching to commercial land excludes floor from submission and preserves its value', () => {
  const propertyFields: PropertyField[] = [
    {
      code: 'commercial_property_type',
      name: 'Тип помещения',
      kind: 'enum',
      required: true,
      options: ['Склад', 'Коммерческая земля'],
    },
    {
      code: 'area',
      name: 'Общая площадь',
      kind: 'number',
      required: true,
      options: [],
    },
    {
      code: 'floor',
      name: 'Этаж',
      kind: 'number',
      required: false,
      options: [],
    },
  ];
  const onCommercialTypeChange = vi.fn();
  const fields = (commercialType: string) => (
    <form>
      <ListingPropertyFields
        category="commercial"
        attributes={{ commercial_property_type: 'Склад', area: 40, floor: 2 }}
        propertyFields={propertyFields}
        commercialType={commercialType}
        dirty
        disabled={false}
        onCommercialTypeChange={onCommercialTypeChange}
      />
    </form>
  );
  const { rerender } = render(fields('Склад'));
  const floor = screen.getByLabelText<HTMLInputElement>('Этаж');
  const form = floor.form!;
  fireEvent.click(screen.getByRole('radio', { name: 'Коммерческая земля' }));
  expect(onCommercialTypeChange).toHaveBeenCalledWith('Коммерческая земля');
  rerender(fields('Коммерческая земля'));
  expect(screen.getByLabelText('Площадь участка, м² *')).toBeTruthy();
  expect(screen.queryByLabelText('Этаж')).toBeNull();
  expect(new FormData(form).has('floor')).toBe(false);
  rerender(fields('Склад'));
  expect(new FormData(form).get('floor')).toBe('2');
});

test.each(['apartment', 'secondary', 'new_build'])(
  'apartment sale groups areas and excludes stale attributes from submission (%s)',
  (category) => {
    const propertyFields: PropertyField[] = [
      {
        code: 'highway',
        name: 'Шоссе',
        kind: 'string',
        required: false,
        options: [],
      },
      {
        code: 'kitchen_area',
        name: 'Площадь кухни',
        kind: 'number',
        required: false,
        options: [],
      },
      {
        code: 'living_area',
        name: 'Жилая площадь',
        kind: 'number',
        required: false,
        options: [],
      },
      {
        code: 'market',
        name: 'Рынок',
        kind: 'string',
        required: false,
        options: [],
      },
      {
        code: 'highway_distance',
        name: 'До шоссе, км',
        kind: 'number',
        required: false,
        options: [],
      },
      {
        code: 'area',
        name: 'Общая площадь',
        kind: 'number',
        required: true,
        options: [],
      },
    ];
    const { container } = render(
      <form>
        <ListingPropertyFields
          apartmentSteps
          category={category}
          deal="sale"
          attributes={{
            area: 60,
            kitchen_area: 0,
            highway: 'М4',
            highway_distance: 7.25,
            market: 'Вторичное жильё',
          }}
          propertyFields={propertyFields}
          commercialType={undefined}
          dirty={false}
          disabled={false}
        />
      </form>,
    );
    expect(screen.getAllByRole('spinbutton')).toEqual([
      screen.getByLabelText('Общая площадь *'),
      screen.getByLabelText('Жилая площадь'),
      screen.getByLabelText('Площадь кухни'),
    ]);
    expect(
      screen.getByLabelText<HTMLInputElement>('Площадь кухни').required,
    ).toBe(false);
    expect(screen.queryByLabelText('Шоссе')).toBeNull();
    expect(screen.queryByLabelText('Рынок')).toBeNull();
    const values = new FormData(container.querySelector('form')!);
    for (const key of ['highway', 'highway_distance', 'market'])
      expect(values.has(key)).toBe(false);
    expect(values.get('kitchen_area')).toBe('0');
  },
);

const ownerAttributes = {
  rooms: 2,
  floor: -1,
  floors: 17,
  living_area: 31.25,
  kitchen_area: 0,
  highway: 'М4',
  highway_distance: 0,
  gated_territory: false,
  okrug: 'Химки',
  parking: 'Два места у дома',
  elevator: true,
  passenger_elevators: 2,
  freight_elevators: 0,
  area: 48,
  renovation: 'Косметический',
  internet: true,
};
const ownerFields: PropertyField[] = (
  [
    ['rooms', 'Комнаты', 'number'],
    ['floor', 'Этаж', 'number'],
    ['floors', 'Этажей', 'number'],
    ['living_area', 'Жилая площадь', 'number'],
    ['kitchen_area', 'Площадь кухни', 'number'],
    ['highway', 'Шоссе', 'string'],
    ['highway_distance', 'До шоссе, км', 'number'],
    ['gated_territory', 'Закрытая территория', 'boolean'],
    ['okrug', 'Округ', 'string'],
    ['parking', 'Парковка', 'string'],
    ['elevator', 'Лифт', 'boolean'],
    ['passenger_elevators', 'Пассажирские лифты', 'number'],
    ['freight_elevators', 'Грузовые лифты', 'number'],
    ['area', 'Общая площадь', 'number'],
    ['renovation', 'Ремонт', 'string'],
    ['internet', 'Интернет', 'boolean'],
  ] as const
).map(([code, name, kind]) => ({
  code,
  name,
  kind,
  required: code === 'area',
  options: [],
}));

function OwnerAttributes({
  deal,
  controlled = false,
  saved = ownerAttributes,
  error = false,
  onMetricChange = vi.fn(),
}: {
  deal: string;
  controlled?: boolean;
  saved?: Record<string, unknown>;
  error?: boolean;
  onMetricChange?: (code: string, value: string) => void;
}) {
  const [values, setValues] = useState(saved);
  return (
    <form>
      <details open={!error}>
        <summary>Характеристики</summary>
        <ListingPropertyFields
          ownerEditor
          onMetricChange={onMetricChange}
          apartmentSteps
          category="apartment"
          deal={deal}
          attributes={values}
          propertyFields={ownerFields}
          commercialType={undefined}
          dirty={false}
          disabled={false}
          issues={
            error ? { passenger_elevators: 'Проверьте число лифтов' } : {}
          }
          {...(controlled && {
            onFieldChange: (code: string, value: string) =>
              setValues((prev) => ({ ...prev, [code]: value })),
          })}
        />
      </details>
    </form>
  );
}

test.each([false, true])(
  'owner metrics preserve decimal areas, studio, basement and ground floor (controlled %s)',
  (controlled) => {
    const onMetricChange = vi.fn();
    render(
      <OwnerAttributes
        deal="sale"
        controlled={controlled}
        onMetricChange={onMetricChange}
      />,
    );
    const { floor, floors, paste } = floorInputs();
    const form = floor.form!;
    const rooms = () => new FormData(form).get('rooms');
    const area = screen.getByLabelText<HTMLInputElement>('Общая площадь *');
    const kitchen = screen.getByLabelText<HTMLInputElement>('Площадь кухни');
    const living = screen.getByLabelText<HTMLInputElement>('Жилая площадь');
    expect(form.querySelectorAll('[data-unit="м²"]')).toHaveLength(3);
    expect(living.value).toBe('31,25');
    expect(kitchen.value).toBe('0');
    expect(floor.value).toBe('-1');
    fireEvent.click(screen.getByRole('button', { name: 'Этаж выше' }));
    expect(floor.value).toBe('0');
    fireEvent.click(
      screen.getByRole('button', { name: 'Увеличить этажность' }),
    );
    expect(floors.value).toBe('18');
    fireEvent.click(
      within(
        screen.getByRole('group', { name: 'Быстрый выбор количества комнат' }),
      ).getByRole('button', { name: '3' }),
    );
    expect(rooms()).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Студия' }));
    expect(rooms()).toBe('0');
    fireEvent.change(area, { target: { value: '0' } });
    expect(area.checkValidity()).toBe(false);
    fireEvent.change(area, { target: { value: '48,125 м²' } });
    expect(area.checkValidity()).toBe(true);
    expect(area.value).toBe('48,125');
    if (!controlled)
      expect(onMetricChange).toHaveBeenCalledWith('area', '48.125');
    fireEvent.change(area, { target: { value: 'bad-data' } });
    expect(area.value).toBe('48,125');
    fireEvent.change(kitchen, { target: { value: '8.05' } });
    expect(kitchen.value).toBe('8,05');
    fireEvent.change(living, { target: { value: '' } });
    expect(living.value).toBe('');
    const formData = new FormData(form);
    // jsdom does not dispatch the browser's formdata event itself.
    form.dispatchEvent(Object.assign(new Event('formdata'), { formData }));
    expect(Object.fromEntries(formData)).toMatchObject({
      area: '48.125',
      living_area: '',
      kitchen_area: '8.05',
      floor: '0',
      floors: '18',
      rooms: '0',
    });
    if (!controlled) {
      paste('7/12');
      expect(screen.getByRole('button', { name: 'Заменить' })).toBeTruthy();
      act(() => form.reset());
      expect(screen.queryByRole('button', { name: 'Заменить' })).toBeNull();
      expect(area.value).toBe('48');
      expect(living.value).toBe('31,25');
      expect(kitchen.value).toBe('0');
      expect(rooms()).toBe('2');
      expect(floorInputs().floor.value).toBe('-1');
      expect(floorInputs().floors.value).toBe('17');
    }
  },
);

test.each(['sale', 'long_rent', 'short_rent'])(
  'owner apartment editor excludes stale house data after editing and reopening a %s draft',
  (deal) => {
    const { container, rerender } = render(<OwnerAttributes deal={deal} />);
    expect(screen.queryByText('Сохранить характеристики')).toBeNull();
    const form = container.querySelector('form')!;
    const building = form.querySelector<HTMLDetailsElement>(
      'details[data-section="building"]',
    )!;
    expect(building.open).toBe(false);
    expect(
      screen.getByLabelText('Общая площадь *').closest('details[data-section]'),
    ).toBeNull();
    for (const name of ['Шоссе', 'До шоссе, км', 'Закрытая территория']) {
      expect(screen.queryByLabelText(name)).toBeNull();
    }
    fireEvent.click(screen.getByText('Дом и парковка'));
    expect(building.open).toBe(true);
    expect(screen.getByRole('combobox', { name: 'Округ' })).toHaveProperty(
      'value',
      'Химки',
    );
    const parking = screen.getByRole('combobox', { name: 'Парковка' });
    expect(parking).toHaveProperty('value', 'Два места у дома');
    expect(screen.getByRole('combobox', { name: 'Лифт' })).toHaveProperty(
      'value',
      'true',
    );
    const inc = screen.getByRole('button', {
      name: 'Увеличить — Пассажирские лифты',
    });
    fireEvent.change(parking, { target: { value: 'Подземная' } });
    fireEvent.click(inc);
    expect(new FormData(form).get('passenger_elevators')).toBe('3');
    act(() => form.reset());
    expect(new FormData(form).get('passenger_elevators')).toBe('2');
    expect(parking).toHaveProperty('value', 'Два места у дома');
    fireEvent.change(parking, { target: { value: 'Подземная' } });
    fireEvent.change(screen.getByLabelText('Пассажирские лифты'), {
      target: { value: '4' },
    });
    fireEvent.click(inc);
    fireEvent.click(screen.getByText('Дом и парковка'));
    const data = Object.fromEntries(new FormData(form));
    for (const key of ['highway', 'highway_distance', 'gated_territory'])
      expect(data).not.toHaveProperty(key);
    expect(data).toMatchObject({
      okrug: 'Химки',
      parking: 'Подземная',
      elevator: 'true',
      passenger_elevators: '5',
      freight_elevators: '0',
    });
    rerender(<OwnerAttributes key="reopened" saved={data} deal={deal} />);
    expect(
      Object.fromEntries(new FormData(container.querySelector('form')!)),
    ).toEqual(data);
  },
);

test('published editor controls keep custom parking available and reveal validation inside the enclosing section', () => {
  const { container, rerender } = render(
    <OwnerAttributes controlled deal="sale" />,
  );
  fireEvent.click(screen.getByText('Дом и парковка'));
  const parking = screen.getByRole('combobox', { name: 'Парковка' });
  fireEvent.change(parking, { target: { value: 'Наземная' } });
  fireEvent.change(parking, { target: { value: 'Два места у дома' } });
  expect(parking).toHaveProperty('value', 'Два места у дома');
  fireEvent.click(
    screen.getByRole('button', { name: 'Уменьшить — Пассажирские лифты' }),
  );
  expect(
    new FormData(container.querySelector('form')!).get('passenger_elevators'),
  ).toBe('1');
  fireEvent.click(screen.getByText('Дом и парковка'));
  rerender(<OwnerAttributes controlled deal="sale" error />);
  expect(container.querySelectorAll('details[open]')).toHaveLength(2);
  expect(
    screen
      .getByRole('spinbutton', { name: 'Пассажирские лифты' })
      .getAttribute('aria-invalid'),
  ).toBe('true');
});
