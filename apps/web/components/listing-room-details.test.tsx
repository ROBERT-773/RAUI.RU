import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { roomAreaSummary } from '../lib/listing-room-details';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);

function Apartment({
  bathrooms = [1, 0],
  legacy = false,
  sapphire = true,
  error,
}: {
  bathrooms?: number[];
  legacy?: boolean;
  sapphire?: boolean;
  error?: string;
}) {
  const [values, setValues] = useState<Record<string, unknown>>({
    area: 48,
    rooms: 2,
    kitchen_area: 8,
    living_area: 29,
    bathroom_area: 3.5,
    room_details: '[{"area":16,"layout":"isolated"},{"area":13}]',
    combined_bathrooms: bathrooms[0],
    separate_bathrooms: bathrooms[1],
  });
  const fields: PropertyField[] = [
    {
      code: 'kitchen_area',
      name: 'Площадь кухни, м²',
      kind: 'number',
      required: true,
      options: [],
    },
    {
      code: 'living_area',
      name: 'Жилая площадь, м²',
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
  ];
  if (!legacy)
    fields.push({
      code: 'bathroom_area',
      name: 'Площадь санузлов, м²',
      kind: 'number',
      required: false,
      options: [],
    });
  return (
    <form>
      <ListingPropertyFields
        sapphire={sapphire}
        issues={error ? { bathroom_area: error } : {}}
        apartmentSteps
        category="apartment"
        deal="sale"
        attributes={values}
        propertyFields={fields}
        commercialType={undefined}
        dirty={false}
        disabled={false}
        onFieldChange={(code, value) =>
          setValues((old) => ({ ...old, [code]: value }))
        }
      />
    </form>
  );
}

test('areas share one kitchen value and never submit a bathroom as a room', () => {
  const { container } = render(<Apartment />);
  fireEvent.click(screen.getByText('Площади и планировка комнат'));
  const main = screen.getByLabelText('Площадь кухни, м² *');
  expect(screen.queryByLabelText('Кухня, м²')).toBeNull();
  const total = screen.getByLabelText('Сумма площадей');
  expect(screen.getByLabelText('Санузел, м²')).toHaveProperty('value', '3,5');
  expect(
    document.getElementById(main.getAttribute('aria-describedby')!)?.hidden,
  ).toBe(true);
  expect(screen.getByText(/Кухня — 8 м²/)).toBeTruthy();
  fireEvent.change(main, { target: { value: '9,5' } });
  expect(screen.getByText(/Кухня — 9,5 м²/)).toBeTruthy();
  fireEvent.change(main, { target: { value: '10,5' } });
  expect(main).toHaveProperty('value', '10,5');
  fireEvent.change(screen.getByLabelText('Площадь комнаты 1, м²'), {
    target: { value: '16.5' },
  });
  fireEvent.change(screen.getByLabelText('Санузел, м²'), {
    target: { value: '4,25' },
  });
  expect(total.textContent).toContain('Комнаты 29,5 м²');
  expect(total.textContent).toContain('Всего учтено 44,25 м²');
  expect(total.textContent).toContain('Осталось 3,75 м²');
  const data = new FormData(container.querySelector('form')!);
  expect(data.getAll('kitchen_area')).toEqual(['10,5']);
  expect(data.getAll('bathroom_area')).toEqual(['4.25']);
  expect(data.get('living_area')).toBe('29');
  expect(data.get('room_details')).toBe(
    '[{"area":16.5,"layout":"isolated"},{"area":13}]',
  );
  expect(Array.from(data.keys()).sort()).toEqual([
    'bathroom_area',
    'kitchen_area',
    'living_area',
    'room_details',
  ]);
});

test('one combined bathroom area follows bathroom counts and reports excess area', () => {
  render(<Apartment bathrooms={[1, 1]} />);
  fireEvent.click(screen.getByText('Площади и планировка комнат'));
  fireEvent.change(screen.getByLabelText('Санузлы, м²'), {
    target: { value: '12' },
  });
  expect(screen.getByLabelText('Сумма площадей').textContent).toContain(
    'Сверх общей площади 1 м²',
  );
});

test('legacy catalogs omit the unsupported bathroom area; other editors retain their number input', () => {
  const { container, unmount } = render(<Apartment legacy />);
  expect(screen.queryByLabelText('Санузел, м²')).toBeNull();
  expect(container.querySelector('[name="bathroom_area"]')).toBeNull();
  unmount();
  render(<Apartment sapphire={false} />);
  expect(screen.getByLabelText('Площадь санузлов, м²')).toHaveProperty(
    'type',
    'number',
  );
});

test('a bathroom validation issue opens the plan and links the visible field to its error', () => {
  render(<Apartment error="Проверьте площадь санузла." />);
  const bathroom = screen.getByLabelText('Санузел, м²');
  expect(bathroom.closest('details')?.open).toBe(true);
  expect(bathroom.getAttribute('aria-invalid')).toBe('true');
  expect(bathroom.getAttribute('aria-describedby')).toBe(
    screen.getByRole('alert').id,
  );
});

test('area hints open on keyboard focus, touch and mouse hover and dismiss on Escape', () => {
  render(<Apartment />);
  const living = screen.getByRole('button', {
    name: 'Как считать жилую площадь',
  });
  const kitchen = screen.getByRole('button', {
    name: 'Как указать площадь кухни',
  });
  fireEvent.focus(living);
  expect(screen.getByRole('tooltip').textContent).toContain(
    'Сложите площади жилых комнат',
  );
  fireEvent.keyDown(living, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(kitchen);
  expect(screen.getByRole('tooltip').textContent).toContain('введите 0');
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerOver(living, { pointerType: 'mouse' });
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.pointerOut(living, { pointerType: 'mouse' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});

test('area totals handle optional kitchen, unknown total and decimal rounding', () => {
  expect(roomAreaSummary([{}, { area: 11.2 }], undefined, '3,1', '')).toEqual({
    rooms: 11.2,
    sum: 14.3,
    remainder: undefined,
  });
  expect(
    roomAreaSummary([{ area: 0.1 }], '0.2', undefined, '0.3').remainder,
  ).toBe(0);
});
