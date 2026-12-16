import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import PublicationLivePreview from './publication-live-preview';

afterEach(cleanup);

const flat = {
  category: 'apartment',
  deal: 'long_rent',
  attributes: { rooms: 2, area: 48 },
};
const edit = {
  title: vi.fn(),
  description: vi.fn(),
  price: vi.fn(),
  titleLimit: 200,
  descriptionLimit: 3000,
};
const facts = () =>
  screen
    .queryAllByRole('listitem')
    .map((item) => item.textContent?.replace(/\s/g, ' '));

test('the editable automatic heading keeps area and rooms once, without entering a title', () => {
  render(<PublicationLivePreview {...flat} edit={edit} />);
  const button = screen.getByRole('button', { name: 'Редактировать название' });
  expect(button.textContent).toBe('2-комнатная квартира, 48\u00a0м²');
  expect(screen.queryByRole('list', { name: 'Характеристики' })).toBeNull();
  fireEvent.click(button);
  expect(screen.getByLabelText('Название в предпросмотре')).toHaveProperty(
    'value',
    '',
  );
  expect(edit.title).not.toHaveBeenCalled();
});

test.each([
  ['С видом на реку', ['48 м²', '2 комн.']],
  ['Квартира 48 м² у реки', ['2 комн.']],
  ['2-комнатная квартира у метро', ['48 м²']],
  ['2-комнатная квартира, 48 м²', []],
  ['12-комнатная квартира, 148 м²', ['48 м²', '2 комн.']],
  ['Вид на парк, 48,5 м²', ['48 м²', '2 комн.']],
] as const)(
  'keeps only facts absent from the author title %s',
  (title, expected) => {
    render(<PublicationLivePreview {...flat} title={title} />);
    expect(screen.getByText(title)).toBeTruthy();
    expect(facts()).toEqual(expected);
  },
);

test.each([
  ['apartment', { rooms: 0 }, 'Студия'],
  ['secondary', { rooms: '0' }, 'Студия'],
  ['new_build', { rooms: 'studio' }, 'Студия в новостройке'],
  ['aparthotel', { studio: true }, 'Апартаменты-студия'],
] as const)(
  'keeps a studio visible once for %s',
  (category, attributes, heading) => {
    const item = { category, attributes: { ...attributes, area: '36,5' } };
    const { rerender } = render(<PublicationLivePreview {...item} />);
    expect(screen.getByText(heading + ', 36,5 м²')).toBeTruthy();
    expect(facts()).toEqual([]);
    rerender(<PublicationLivePreview {...item} title="Уютная квартира" />);
    expect(facts()).toEqual(['36,5 м²', 'Студия']);
    rerender(<PublicationLivePreview {...item} title="Студия с ремонтом" />);
    expect(facts()).toEqual(['36,5 м²']);
  },
);

test('the visual unit separator never alters the author input', () => {
  const title = 'Вид на реку, 48 м²';
  render(<PublicationLivePreview {...flat} title={title} edit={edit} />);
  const button = screen.getByRole('button', { name: 'Редактировать название' });
  expect(button.textContent).toBe('Вид на реку, 48\u00a0м²');
  fireEvent.click(button);
  expect(screen.getByLabelText('Название в предпросмотре')).toHaveProperty(
    'value',
    title,
  );
});

test('unrelated short stay times survive, empty rooms do not turn into a studio', () => {
  const item = {
    ...flat,
    deal: 'short_rent',
    terms: { checkInTime: '15:45', checkOutTime: '09:30' },
  };
  const { rerender } = render(<PublicationLivePreview {...item} />);
  expect(facts()).toEqual(['Время заезда 15:45', 'Время выезда 09:30']);
  rerender(
    <PublicationLivePreview
      {...flat}
      attributes={{ rooms: '', area: '48,5' }}
      title="У реки"
    />,
  );
  expect(facts()).toEqual(['48,5 м²']);
});

test('price can wrap between groups, with the amount and period units attached', () => {
  render(<PublicationLivePreview {...flat} edit={edit} price={12345678.91} />);
  expect(
    screen.getByRole('button', { name: 'Редактировать цену' }).textContent,
  ).toBe('12 345 678,91\u00a0₽ /\u00a0мес.');
});
