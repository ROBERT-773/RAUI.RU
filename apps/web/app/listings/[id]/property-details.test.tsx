import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PropertyDescription, PropertyFacts } from './property-details';

afterEach(cleanup);

test('one continuous description precedes the disclosure, ending its preview at a sentence', () => {
  const preview = 'Дом рядом с парком. '.repeat(12).trim();
  const text =
    preview +
    '\nОтличный вариант для семьи с детьми, ' +
    'рядом школа и детский сад '.repeat(9).trim();
  const { container } = render(<PropertyDescription text={text} />);
  const paragraph = container.querySelector('p')!;
  const details = container.querySelector('details')!;
  expect(paragraph.firstChild?.textContent).toBe(preview);
  expect(paragraph.textContent).toBe(text);
  expect(paragraph.nextElementSibling).toBe(details);
  expect(container.querySelectorAll('p')).toHaveLength(1);
  expect(
    screen
      .getByText('Читать далее')
      .closest('summary')
      ?.getAttribute('aria-controls'),
  ).toBe(paragraph.querySelector('span')?.id);
  screen.getByText('Читать далее').click();
  expect(details.open).toBe(true);
  expect(paragraph.textContent).toBe(text);
  screen.getByText('Свернуть описание').click();
  expect(details.open).toBe(false);
});

test('a description without punctuation stops between words, never inside a long word', () => {
  const text = 'квартира '.repeat(50).trim();
  const { container, rerender } = render(<PropertyDescription text={text} />);
  const partial = container.querySelector('p')?.firstChild?.textContent;
  expect(partial).toMatch(/квартира$/u);
  expect(text.at(partial!.length)).toBe(' ');
  rerender(<PropertyDescription text={'я'.repeat(400)} />);
  expect(container.querySelector('details')).toBeNull();
  rerender(<PropertyDescription text="Короткое описание." />);
  expect(container.querySelector('details')).toBeNull();
});

test('decimal numbers and areas use Russian formatting, years stay intact', () => {
  const { container } = render(
    <PropertyFacts
      items={[
        ['rooms', 2],
        ['area', 59.3],
        ['floor', 4],
        ['kitchen_area', '9.85'],
        ['living_area', 31.4],
        ['building_year', 2017],
      ]}
    />,
  );
  for (const value of ['59,3', '9,85', '31,4', '2017'])
    expect(screen.getByText(value)).toBeTruthy();
  const details = container.querySelector('details')!;
  screen.getByText('Все характеристики').click();
  expect(details.open).toBe(true);
  screen.getByText('Свернуть характеристики').click();
  expect(details.open).toBe(false);
});

test('country house details show the intended use and separate amenity values', () => {
  render(
    <PropertyFacts
      items={[
        ['country_house_use', 'permanent'],
        ['bathhouse', true],
        ['swimming_pool', false],
        ['terrace', true],
      ]}
    />,
  );
  expect(
    screen.getByText('Назначение дома').nextElementSibling?.textContent,
  ).toBe('Постоянное проживание');
  expect(screen.getByText('Баня').nextElementSibling?.textContent).toBe('Да');
  expect(screen.getByText('Бассейн').nextElementSibling?.textContent).toBe(
    'Нет',
  );
  expect(screen.getByText('Терраса').nextElementSibling?.textContent).toBe(
    'Да',
  );
});

test('new build handover, finish and contract stay independent of building year and renovation', () => {
  const fields: [string, unknown][] = [
    ['building_year', 2010],
    ['renovation', 'Косметический'],
  ];
  const { rerender } = render(
    <PropertyFacts
      items={fields}
      newBuild={{
        completionStatus: 'under_construction',
        completionYear: 2027,
        completionQuarter: 2,
        finish: 'fine_with_furniture',
        saleContract: 'assignment',
      }}
    />,
  );
  expect(screen.getByText('2-й квартал 2027')).toBeTruthy();
  expect(screen.getByText('Чистовая с мебелью')).toBeTruthy();
  expect(screen.getByText('Вид договора').nextElementSibling?.textContent).toBe(
    'Переуступка',
  );
  expect(screen.getByText('2010')).toBeTruthy();
  expect(screen.getByText('Косметический')).toBeTruthy();
  rerender(
    <PropertyFacts
      items={fields}
      newBuild={{
        completionStatus: 'completed',
        completionYear: 2027,
        completionQuarter: 2,
      }}
    />,
  );
  expect(screen.getByText('Сдан')).toBeTruthy();
  expect(screen.queryByText('2-й квартал 2027')).toBeNull();
  rerender(<PropertyFacts items={fields} />);
  expect(screen.queryByText('Срок сдачи ЖК')).toBeNull();
  expect(screen.queryByText('Отделка новостройки')).toBeNull();
  expect(screen.queryByText('Вид договора')).toBeNull();
});

test('a room card shows the three explicit facts and keeps the total area separate', () => {
  render(
    <PropertyFacts
      room
      items={[
        ['rooms', 8],
        ['rooms_in_apartment', 3],
        ['rooms_for_rent', 2],
        ['area', 60],
        ['room_area', 14.5],
        ['room_details', '[{"area":16,"layout":"isolated"}]'],
      ]}
    />,
  );
  expect(
    screen.getByText('Комнат в квартире').nextElementSibling?.textContent,
  ).toBe('3');
  expect(
    screen.getByText('Комнат в аренду').nextElementSibling?.textContent,
  ).toBe('2');
  expect(
    screen.getByText('Общая площадь, м²').nextElementSibling?.textContent,
  ).toBe('60');
  expect(
    screen.getByText('Площадь комнаты, м²').nextElementSibling?.textContent,
  ).toBe('14,5');
  expect(screen.queryByText('Комнаты')).toBeNull();
  expect(screen.queryByText('16 м²', { exact: false })).toBeNull();
});

test('a pair of rooms displays both areas and layouts alongside the total', () => {
  render(
    <PropertyFacts
      room
      expanded
      items={[
        ['rooms_in_apartment', 3],
        ['area', 72],
        ['room_area', 31],
        [
          'room_details',
          '[{"area":17,"layout":"isolated"},{"area":14,"layout":"passage"}]',
        ],
      ]}
    />,
  );
  expect(
    screen.getByText('Площадь комнат, м²').nextElementSibling?.textContent,
  ).toBe('31');
  expect(screen.getByText('Площади и планировка комнат')).toBeTruthy();
  expect(screen.getByText('17 м² · Изолированная')).toBeTruthy();
  expect(screen.getByText('14 м² · Проходная')).toBeTruthy();
});

test('legacy room counts and layout areas never create an explicit room fact', () => {
  render(
    <PropertyFacts
      room
      items={[
        ['rooms', 8],
        ['area', 50],
        ['room_details', '[{"area":16}]'],
      ]}
    />,
  );
  expect(screen.getByText('Общая площадь, м²')).toBeTruthy();
  expect(screen.getByText('16 м²')).toBeTruthy();
  expect(screen.queryByText('Комнат в квартире')).toBeNull();
  expect(screen.queryByText('Площадь комнаты, м²')).toBeNull();
});

test('publishes the known accessibility facts independently of the ordinary elevator', () => {
  const { rerender } = render(
    <PropertyFacts
      items={[
        ['elevator', true],
        ['accessible_building_entrance', false],
        ['accessible_unit_entrance', 'unknown'],
        ['entrance_door_width', 'cm_62_64'],
        ['bathroom_door_width', 'cm_62_64'],
        ['interior_door_width', 'cm_80_plus'],
      ]}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Доступная среда' })).toBeTruthy();
  expect(screen.getByText('Лифт').nextElementSibling?.textContent).toBe('Да');
  expect(
    screen.getByText('Безбарьерный вход в подъезд').nextElementSibling
      ?.textContent,
  ).toBe('Нет');
  expect(screen.queryByText('Безбарьерный вход в квартиру')).toBeNull();
  expect(screen.queryByText('Входная дверь')).toBeNull();
  expect(screen.getByText('62–64 см')).toBeTruthy();
  expect(screen.getByText('от 80 см')).toBeTruthy();
  rerender(<PropertyFacts items={[['elevator', true]]} />);
  expect(screen.queryByRole('heading', { name: 'Доступная среда' })).toBeNull();
});

test('shows only confirmed commercial infrastructure in its own public section', () => {
  const { rerender } = render(
    <PropertyFacts
      items={[
        ['commercial_has_cafe', true],
        ['commercial_has_park', false],
        ['commercial_has_atm', 'true'],
        ['commercial_has_fitness', true],
      ]}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Инфраструктура' })).toBeTruthy();
  expect(screen.getByText('Кафе · Фитнес-центр')).toBeTruthy();
  expect(screen.queryByText(/Парк|Банкомат/)).toBeNull();
  rerender(<PropertyFacts items={[['commercial_has_park', false]]} />);
  expect(screen.queryByRole('heading', { name: 'Инфраструктура' })).toBeNull();
});
