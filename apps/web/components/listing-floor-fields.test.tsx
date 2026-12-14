import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {
  commercialLand,
  listingAttributeFields,
} from '../lib/listing-attribute-fields';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);

function FloorForm({
  category = 'commercial',
  commercialType = 'Офис',
  required,
}: {
  category?: string;
  commercialType?: string;
  required?: string;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const fields: PropertyField[] = [
    {
      code: 'floor',
      name: 'Этаж',
      required: required === 'floor',
      kind: 'number',
      options: [],
    },
    {
      code: 'floors',
      name: 'Этажей',
      required: required === 'floors',
      kind: 'number',
      options: [],
    },
  ];
  return (
    <form>
      <ListingPropertyFields
        sapphire
        category={category}
        commercialType={commercialType}
        attributes={values}
        propertyFields={listingAttributeFields(
          category,
          fields,
          commercialType,
        )}
        onFieldChange={(code, value) =>
          setValues((previous) => ({ ...previous, [code]: value }))
        }
        dirty={false}
        disabled={false}
      />
    </form>
  );
}

test.each([
  'apartment',
  'secondary',
  'new_build',
  'commercial',
  'room',
  'aparthotel',
  'parking',
])(
  '%s uses the same floor controls and presets without assuming a floor count',
  (category) => {
    const { container } = render(<FloorForm category={category} />);
    const section = container.querySelector('summary');
    if (section) fireEvent.click(section);
    const floor = screen.getByLabelText<HTMLInputElement>('Этаж');
    const floors = screen.getByLabelText<HTMLInputElement>('Этажей');
    const data = () => Object.fromEntries(new FormData(floor.form!));
    expect(data()).toMatchObject({ floor: '', floors: '' });
    expect(screen.getAllByRole('spinbutton')).toHaveLength(2);
    expect(within(floor.parentElement!).getAllByRole('button')).toHaveLength(2);
    expect(within(floors.parentElement!).getAllByRole('button')).toHaveLength(
      2,
    );
    const last = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Последний',
    });
    expect(last.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Первый' }));
    expect(data()).toMatchObject({ floor: '1', floors: '' });
    fireEvent.change(floors, { target: { value: '12' } });
    fireEvent.click(last);
    expect(data()).toMatchObject({ floor: '12', floors: '12' });
    expect(last.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Этаж ниже' }));
    expect(last.getAttribute('aria-pressed')).toBe('false');
    expect(data()).toMatchObject({ floor: '11', floors: '12' });
  },
);

test('optional office metrics stay in one collapsible section with its own progress', () => {
  const { container } = render(<FloorForm />);
  const section = container.querySelector('summary')!;
  expect(section.textContent).toContain('Здание и помещение');
  expect(section.textContent).toContain('0 / 2');
  fireEvent.click(section);
  fireEvent.click(screen.getByRole('button', { name: 'Увеличить этажность' }));
  expect(section.textContent).toContain('1 / 2');
  fireEvent.click(screen.getByRole('button', { name: 'Первый' }));
  expect(section.textContent).toContain('2 / 2');
});

test.each(['floor', 'floors'])(
  'required %s keeps both office controls visible and leaves no empty section',
  (required) => {
    const { container } = render(<FloorForm required={required} />);
    expect(container.querySelector('details')).toBeNull();
    const inputs = screen.getAllByRole<HTMLInputElement>('spinbutton');
    expect(inputs.map((input) => input.name)).toEqual(['floor', 'floors']);
    expect(
      inputs.filter((input) => input.required).map((input) => input.name),
    ).toEqual([required]);
  },
);

test.each(['house', 'townhouse'])(
  '%s only asks for the building height and never steps through zero',
  (category) => {
    const { container } = render(<FloorForm category={category} />);
    expect(container.querySelector('summary')).toBeNull();
    expect(screen.queryByLabelText('Этаж')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Выбрать этаж' })).toBeNull();
    const floors = screen.getByLabelText<HTMLInputElement>('Этажей');
    const minus = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Уменьшить этажность',
    });
    expect(floors.value).toBe('');
    expect(minus.disabled).toBe(true);
    fireEvent.change(floors, { target: { value: '-1' } });
    expect(floors.checkValidity()).toBe(false);
    fireEvent.click(
      screen.getByRole('button', { name: 'Увеличить этажность' }),
    );
    expect(floors.value).toBe('1');
    expect(minus.disabled).toBe(true);
  },
);

test.each(['land', 'commercial'])(
  '%s plot has no floor fields or empty building section',
  (category) => {
    const { container } = render(
      <FloorForm category={category} commercialType={commercialLand} />,
    );
    expect(container.querySelector('details')).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Выбрать этаж' })).toBeNull();
  },
);
