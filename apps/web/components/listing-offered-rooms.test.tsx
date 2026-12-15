import { afterEach, expect, test } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { useState } from 'react';
import { listingCardTitle, cleanListingAttributes } from '@raui/types/product';
import { attributeIssues } from '../lib/listing-form-validation';
import { listingAttributeFields } from '../lib/listing-attribute-fields';
import { composeCopy } from '../lib/listing-description';
import { listingInputTarget, revealField } from './listing-editor-shell';
import ListingOfferedRooms from './listing-offered-rooms';
import ListingPropertyFields, {
  type PropertyField,
} from './listing-property-fields';

afterEach(cleanup);
function field(
  code: string,
  name: string,
  kind: PropertyField['kind'] = 'string',
  options: string[] = [],
): PropertyField {
  return { code, name, kind, options, required: false };
}
function Form({
  category,
  deal,
  fields,
  initial,
  editor = false,
}: {
  category: string;
  deal: string;
  fields: PropertyField[];
  initial: Record<string, string>;
  editor?: boolean;
}) {
  const [answers, set] = useState(initial);
  const filtered = listingAttributeFields(
    category,
    fields,
    answers.commercial_property_type,
    answers,
    deal,
  );
  const issues = attributeIssues(filtered, answers, false);
  return (
    <form>
      <ListingPropertyFields
        ownerEditor={editor}
        sapphire={!editor}
        category={category}
        deal={deal}
        disabled={false}
        dirty
        attributes={answers}
        propertyFields={filtered}
        commercialType={answers.commercial_property_type}
        issues={issues}
        onFieldChange={(k, v) =>
          set((prev) =>
            cleanListingAttributes(deal, category, { ...prev, [k]: v }),
          )
        }
      />
      <output data-testid="data">{JSON.stringify(answers)}</output>
    </form>
  );
}
const read = () =>
  JSON.parse(screen.getByTestId('data').textContent ?? '{}') as Record<
    string,
    string
  >;
const change = (node: HTMLElement, value: string) =>
  fireEvent.change(node, { target: { value } });
const partial = {
  area: '72',
  rooms_in_apartment: '3',
  rooms_for_rent: '3',
  room_area: '31',
  room_details: JSON.stringify([
    { layout: 'passage' },
    { area: 17, layout: 'isolated' },
    { area: 14 },
  ]),
};
const clickRoom = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const roomArea = (i: number) =>
  screen.getByLabelText('Площадь комнаты ' + i + ', м²');
const roomPlan = (i: number) =>
  screen.getByLabelText('Планировка комнаты ' + i);
const openRooms = () =>
  document.querySelectorAll('[data-room-fields]:not([hidden])');

test('validation reveals the first deferred answer even before the first error render', () => {
  render(
    <ListingOfferedRooms
      values={partial}
      change={() => {}}
      deal="long_rent"
      help={undefined}
    />,
  );
  expect(openRooms()).toHaveLength(1);
  expect(openRooms()[0]?.contains(roomArea(1))).toBe(true);
  expect(document.activeElement).toBe(document.body);
  clickRoom('Готово');
  expect(document.activeElement).toBe(roomArea(1));
  expect(screen.getByRole('alert').textContent).toContain('площадь комнаты 1');
  for (const code of ['room_details', 'rooms_for_rent', 'room_area']) {
    clickRoom('Изменить комнату 2');
    const target = listingInputTarget(
      document.querySelector<HTMLInputElement>('[name="' + code + '"]'),
    );
    expect(target).toBe(roomArea(1));
    act(() => {
      revealField(target);
      target?.focus();
    });
    expect(openRooms()).toHaveLength(1);
    expect(document.activeElement).toBe(roomArea(1));
  }
});

for (const editor of [false, true]) {
  function roomsForm(initial: Record<string, string>, deal: string) {
    return (
      <Form
        editor={editor}
        category="room"
        deal={deal}
        fields={[
          field('rooms_in_apartment', 'Комнат в квартире', 'number'),
          field('room_area', 'Площадь комнаты, м²', 'number'),
          field('rooms_for_rent', 'Комнат в аренду', 'number'),
          field('room_details', 'Планировка'),
          field('area', 'Площадь', 'number'),
        ]}
        initial={initial}
      />
    );
  }
  function resumePartial(initial: Record<string, string> = partial) {
    return render(roomsForm(initial, 'long_rent'));
  }

  test(
    'layout changes preserve a legacy area independently of the current area, editor=' +
      editor,
    () => {
      resumePartial({
        area: '72',
        rooms_in_apartment: '3',
        rooms_for_rent: '1',
        room_area: '17',
        room_details: '[{"area":12.5,"layout":"isolated"}]',
      });
      expect(screen.getByText('Ранее указано 12,5 м²')).toBeTruthy();
      change(roomPlan(1), 'passage');
      expect(read()).toMatchObject({
        room_area: '17',
        room_details: '[{"area":12.5,"layout":"passage"}]',
      });
      change(roomPlan(1), '');
      expect(read()).toMatchObject({
        room_area: '17',
        room_details: '[{"area":12.5}]',
      });
    },
  );

  test(
    'a legacy detail with no separate room_area survives adding and removing a room, editor=' +
      editor,
    () => {
      resumePartial({
        area: '72',
        rooms_in_apartment: '3',
        rooms_for_rent: '1',
        room_details: '[{"area":12.5}]',
      });
      change(roomPlan(1), 'isolated');
      clickRoom('Добавить комнату');
      expect(JSON.parse(read().room_details!)).toEqual([
        { area: 12.5, layout: 'isolated' },
        {},
      ]);
      change(roomArea(2), '14');
      expect(read().room_area).toBe('26.5');
      clickRoom('Убрать комнату 2');
      expect(read()).toMatchObject({
        room_area: '12.5',
        rooms_for_rent: '1',
        room_details: '[{"layout":"isolated"}]',
      });
    },
  );

  test(
    'changing a two-room sale to short rent keeps both details without adding rooms, editor=' +
      editor,
    () => {
      const saved = {
        area: '72',
        rooms_in_apartment: '3',
        room_area: '31',
        room_details:
          '[{"area":17,"layout":"isolated"},{"area":14,"layout":"passage"}]',
      };
      const { rerender } = render(roomsForm(saved, 'sale'));
      expect(screen.getByText('Комнаты на продажу')).toBeTruthy();
      rerender(roomsForm(saved, 'short_rent'));
      expect(screen.getByText('Комнаты в аренду')).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: 'Добавить комнату' }),
      ).toBeNull();
      expect(screen.getByText('Всего 31 м²')).toBeTruthy();
      clickRoom('Изменить комнату 2');
      change(roomPlan(2), 'isolated');
      clickRoom('Готово');
      expect(read()).toEqual({
        ...saved,
        room_details: saved.room_details.replace('passage', 'isolated'),
      });
      expect(document.querySelector('[name="rooms_for_rent"]')).toBeNull();
    },
  );
  test(
    'an excessive rental count stays editable without creating extra cards, editor=' +
      editor,
    () => {
      resumePartial({
        area: '72',
        rooms_in_apartment: '3',
        rooms_for_rent: '1',
        room_area: '16.5',
        room_details: '[{"layout":"isolated"}]',
      });
      const offered = screen.getByLabelText(/^Комнат в аренду/);
      change(offered, '4');
      expect(screen.getByLabelText(/^Комнат в аренду/)).toBe(offered);
      expect(offered.getAttribute('aria-invalid')).toBe('true');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(read().room_details).toBe('[{"layout":"isolated"}]');
      change(offered, '1');
      expect(offered.hasAttribute('aria-invalid')).toBe(false);
      expect(read().room_area).toBe('16.5');
      change(offered, '2');
      expect(openRooms()).toHaveLength(1);
      expect(openRooms()[0]?.contains(roomArea(2))).toBe(true);
      expect(JSON.parse(read().room_details!)).toEqual([
        { layout: 'isolated', area: 16.5 },
        {},
      ]);
    },
  );
  test(
    'correcting the apartment count creates cards once and preserves existing areas, editor=' +
      editor,
    () => {
      resumePartial({
        area: '72',
        rooms_in_apartment: '1',
        room_area: '17',
        rooms_for_rent: '1',
      });
      change(screen.getByLabelText(/^Комнат в аренду/), '2');
      const apartment = screen.getByLabelText(/^Комнат в квартире/);
      change(apartment, '3');
      expect(JSON.parse(read().room_details!)).toEqual([{ area: 17 }, {}]);
      change(apartment, '1');
      expect(JSON.parse(read().room_details!)).toEqual([{ area: 17 }, {}]);
      change(apartment, '3');
      expect(JSON.parse(read().room_details!)).toEqual([{ area: 17 }, {}]);
    },
  );
  test(
    'finish skips complete rooms, preserves decimal input and folds the last card, editor=' +
      editor,
    () => {
      resumePartial();
      change(roomArea(1), '1');
      change(roomArea(1), '10,');
      expect(openRooms()[0]?.contains(roomArea(1))).toBe(true);
      change(roomArea(1), '10,25');
      fireEvent.keyDown(roomArea(1), { key: 'Enter' });
      expect(document.activeElement).toBe(roomPlan(3));
      expect(openRooms()).toHaveLength(1);
      clickRoom('Готово');
      expect(screen.getByRole('alert').textContent).toContain(
        'планировку комнаты 3',
      );
      change(roomPlan(3), 'isolated');
      clickRoom('Готово');
      expect(openRooms()).toHaveLength(0);
      expect(screen.getByText('Всего 41,25 м²')).toBeTruthy();
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Изменить комнату 3' }),
      );
    },
  );
  test(
    'finish returns to a deferred earlier card and checks the apartment total, editor=' +
      editor,
    () => {
      resumePartial();
      clickRoom('Заполнить комнату 1 позже');
      expect(openRooms()).toHaveLength(0);
      clickRoom('Дополнить комнату 3');
      expect(document.activeElement).toBe(roomPlan(3));
      change(roomPlan(3), 'passage');
      clickRoom('Готово');
      expect(document.activeElement).toBe(roomArea(1));
      change(roomArea(1), '50');
      clickRoom('Готово');
      expect(openRooms()).toHaveLength(1);
      expect(screen.getByRole('alert').textContent).toContain('превышать');
      expect(document.activeElement).toBe(roomArea(1));
      change(roomArea(1), '10');
      clickRoom('Готово');
      expect(openRooms()).toHaveLength(0);
      expect(read().room_area).toBe('41');
    },
  );
  test(
    'removing a room focuses the remaining gap after renumbering, editor=' +
      editor,
    () => {
      resumePartial();
      clickRoom('Убрать комнату 1');
      expect(openRooms()).toHaveLength(1);
      expect(document.activeElement).toBe(roomPlan(2));
      expect(read().rooms_for_rent).toBe('2');
      expect(read().room_area).toBe('31');
    },
  );
  test(
    'saved rooms reopen with their areas and layouts, editor=' + editor,
    () => {
      const fields = [
        field('rooms_in_apartment', 'Комнат в квартире', 'number'),
        field('room_area', 'Площадь комнаты, м²', 'number'),
        field('room_details', 'Планировка'),
        field('area', 'Площадь', 'number'),
      ];
      const saved = {
        rooms_in_apartment: '2',
        room_area: '31',
        area: '72',
        room_details: JSON.stringify([
          { area: 17, layout: 'isolated' },
          { area: 14, layout: 'isolated' },
        ]),
      };
      const mount = (initial: Record<string, string>) =>
        render(
          <Form
            editor={editor}
            category="room"
            deal="sale"
            fields={fields}
            initial={initial}
          />,
        );
      const form = mount(saved);
      const button = (name: string) => screen.getByRole('button', { name });
      const target = () =>
        listingInputTarget(
          document.querySelector<HTMLInputElement>('[name="room_details"]'),
        );
      expect(target()).toBe(button('Изменить комнату 1'));
      expect(screen.getByText('Всего 31 м²')).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: 'Добавить комнату' }),
      ).toBeNull();
      fireEvent.click(button('Изменить комнату 2'));
      const area = screen.getByLabelText('Площадь комнаты 2, м²');
      change(area, '');
      expect(target()).toBe(area);
      expect(screen.queryByText('Всего 17 м²')).toBeNull();
      change(area, '14,75');
      change(screen.getByLabelText('Планировка комнаты 2'), 'passage');
      fireEvent.click(button('Готово'));
      const updated = read();
      expect(updated).toMatchObject({ area: '72', room_area: '31.75' });
      expect(updated.rooms_for_rent).toBeUndefined();
      form.unmount();
      mount(updated);
      expect(button('Изменить комнату 2').textContent).toContain(
        '14,75 м² · Проходная',
      );
      expect(screen.getByText('Всего 31,75 м²')).toBeTruthy();
      expect(read()).toEqual(updated);
    },
  );

  test('two rooms retain separate layouts and totals, editor=' + editor, () => {
    render(
      <Form
        editor={editor}
        category="room"
        deal="long_rent"
        fields={[
          field('rooms_in_apartment', 'Комнат в квартире', 'number'),
          field('room_area', 'Площадь комнаты, м²', 'number'),
          field('rooms_for_rent', 'Комнат в аренду', 'number'),
          field('room_details', 'Планировка'),
          field('area', 'Площадь', 'number'),
        ]}
        initial={{ area: '72', rooms_in_apartment: '3', room_area: '16' }}
      />,
    );
    change(screen.getByLabelText('Планировка комнаты 1'), 'isolated');
    fireEvent.click(screen.getByRole('button', { name: 'Добавить комнату' }));
    expect(document.activeElement).toBe(
      screen.getByLabelText('Площадь комнаты 2, м²'),
    );
    expect(
      screen.queryByRole('button', { name: 'Свернуть комнату 2' }),
    ).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain(
      'площадь комнаты 2',
    );
    change(screen.getByLabelText('Площадь комнаты 2, м²'), '12');
    expect(screen.getByRole('alert').textContent).toContain(
      'планировку комнаты 2',
    );
    change(screen.getByLabelText('Планировка комнаты 2'), 'passage');
    const rooms = read();
    expect(rooms).toMatchObject({
      room_area: '28',
      area: '72',
      rooms_for_rent: '2',
    });
    expect(listingCardTitle('room', rooms)).toBe('2 комнаты, 28 м²');
    const result = composeCopy({
      category: 'room',
      deal: 'long_rent',
      attributes: rooms,
      address: 'Москва',
      price: '',
      title: '',
    });
    expect(result.text).toContain(
      'Сдаётся часть квартиры — 2 комнаты площадью 28 м²',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Изменить комнату 2' }),
    );
    expect(
      screen.queryByRole('button', { name: 'Убрать комнату 1' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Изменить комнату 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Убрать комнату 1' }));
    expect(read()).toMatchObject({
      room_area: '12',
      area: '72',
      rooms_for_rent: '1',
      room_details: '[{"layout":"passage"}]',
    });
  });
}
