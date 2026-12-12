import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { attributeIssues } from '../lib/listing-form-validation';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);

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
        commercialType="Коммерческая земля"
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
  fireEvent.click(screen.getByRole('radio', { name: 'Коммерческая земля' }));
  expect(onCommercialTypeChange).toHaveBeenCalledWith('Коммерческая земля');
  rerender(fields('Коммерческая земля'));
  expect(screen.getByLabelText('Площадь участка, м² *')).toBeTruthy();
  expect(new FormData(floor.form!).has('floor')).toBe(false);
  rerender(fields('Склад'));
  expect(new FormData(floor.form!).get('floor')).toBe('2');
});

test.each(['apartment', 'secondary', 'new_build'])(
  'apartment sale groups areas and keeps stored attributes that are no longer shown (%s)',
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
        required: true,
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
      screen.getByLabelText('Площадь кухни *'),
    ]);
    expect(screen.queryByLabelText('Шоссе')).toBeNull();
    expect(screen.queryByLabelText('Рынок')).toBeNull();
    const values = new FormData(container.querySelector('form')!);
    expect(values.get('highway')).toBe('М4');
    expect(values.get('highway_distance')).toBe('7.25');
    expect(values.get('market')).toBe('Вторичное жильё');
    expect(values.get('kitchen_area')).toBe('0');
  },
);
