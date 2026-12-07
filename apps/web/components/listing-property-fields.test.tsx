import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);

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
