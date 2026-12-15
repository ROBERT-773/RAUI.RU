import { useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import ListingDescriptionField from './listing-description-field';

vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const original = 'Первоначальный текст описания квартиры.';
const facts = {
  deal: 'long_rent',
  category: 'apartment',
  price: '92000',
  title: 'Тихая квартира',
  address: 'Москва, ул. Лобачевского, 8',
  attributes: {
    area: 48,
    kitchen_area: 10,
    rooms: 2,
    floor: 11,
    floors: 17,
    metro: 'Проспект Вернадского',
    metro_walk_minutes: 9,
  },
};
function Editor({
  price = facts.price,
  listingId = 'listing-1',
  deal = facts.deal,
} = {}) {
  const [value, setValue] = useState(original);
  const [title, setTitle] = useState(facts.title);
  return (
    <>
      <input
        aria-label="Название"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <ListingDescriptionField
        listingId={listingId}
        facts={{ ...facts, price, title, deal }}
        issue={null}
        value={value}
        disabled={false}
        onChange={setValue}
        warningId={undefined}
      />
    </>
  );
}
const submit = () =>
  fireEvent.click(
    screen.getByRole('button', { name: 'Сгенерировать описание' }),
  );
const field = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Описание' });
const heading = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Название' });

test('the action below the field requires rooms but allows missing kitchen area, title and price', () => {
  const props = {
    listingId: 'listing-2',
    value: '',
    issue: null,
    disabled: false,
    warningId: undefined,
    onChange: vi.fn(),
  };
  const { rerender } = render(
    <ListingDescriptionField
      {...props}
      facts={{
        ...facts,
        attributes: { ...facts.attributes, rooms: '' },
      }}
    />,
  );
  const button = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сгенерировать описание',
  });
  expect(
    field().compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(field().maxLength).toBe(3000);
  expect(button.disabled).toBe(true);
  expect(screen.getByText(/Для генерации заполните поле/)).toBeTruthy();
  fireEvent.click(button);
  expect(api).not.toHaveBeenCalled();
  rerender(
    <ListingDescriptionField
      {...props}
      facts={{ ...facts, price: '', address: ' ' }}
    />,
  );
  expect(button.disabled).toBe(true);
  rerender(
    <ListingDescriptionField
      {...props}
      facts={{
        ...facts,
        title: '',
        price: '',
        attributes: { ...facts.attributes, kitchen_area: '' },
      }}
    />,
  );
  expect(button.disabled).toBe(false);
  rerender(
    <ListingDescriptionField
      {...props}
      facts={{
        ...facts,
        attributes: { ...facts.attributes, kitchen_area: 49 },
      }}
    />,
  );
  expect(button.disabled).toBe(true);
  rerender(
    <ListingDescriptionField
      {...props}
      facts={{
        ...facts,
        price: '',
        attributes: { ...facts.attributes, rooms: 0, kitchen_area: 0 },
      }}
    />,
  );
  expect(button.disabled).toBe(false);
});

test('generation checks the current title and changes only the description', async () => {
  vi.mocked(api).mockResolvedValue({ blocked: false });
  render(<Editor />);
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getAllByRole('textbox')).toHaveLength(2);
  expect(screen.queryByText(/демо|копирайтер|Циан|Авито|соцсети/iu)).toBeNull();
  submit();
  expect(field().value).toBe(original);
  expect(heading().value).toBe(facts.title);
  const undo = await screen.findByRole('button', {
    name: 'Отменить генерацию',
  });
  expect(heading().value).toBe(facts.title);
  expect(field().value).toContain('Лобачевского');
  expect(field().value).not.toMatch(/школ|парк/iu);
  expect(api).toHaveBeenCalledExactlyOnceWith(
    'v1/listings/content-check',
    'POST',
    { title: heading().value, description: field().value },
    expect.objectContaining({ requireSession: true }),
  );
  fireEvent.click(undo);
  expect(field().value).toBe(original);
  expect(heading().value).toBe(facts.title);
});

test('an optional title stays empty when generating and undo never changes a later title', async () => {
  vi.mocked(api).mockResolvedValue({ blocked: false });
  render(<Editor />);
  fireEvent.change(heading(), { target: { value: '' } });
  submit();
  const undo = await screen.findByRole('button', {
    name: 'Отменить генерацию',
  });
  expect(heading().value).toBe('');
  expect(field().value).toContain('Лобачевского');
  expect(api).toHaveBeenCalledExactlyOnceWith(
    'v1/listings/content-check',
    'POST',
    { title: '', description: field().value },
    expect.objectContaining({ requireSession: true }),
  );
  fireEvent.change(heading(), { target: { value: 'Своё название' } });
  fireEvent.click(undo);
  expect(heading().value).toBe('Своё название');
  expect(field().value).toBe(original);
});

test('older mobile browsers resize to content and reveal the footer only after generation', async () => {
  vi.stubGlobal('CSS', { ...window.CSS, supports: () => false });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.mocked(api).mockResolvedValue({ blocked: false });
  render(<Editor />);
  const area = field();
  const footer = area.parentElement!.lastElementChild!;
  const reveal = vi.fn();
  Object.defineProperty(footer, 'scrollIntoView', { value: reveal });
  Object.defineProperties(area, {
    offsetHeight: { value: 160 },
    clientHeight: { value: 158 },
    scrollHeight: { get: () => (area.value.length > 100 ? 370 : 170) },
  });
  submit();
  await waitFor(() => expect(area.style.height).toBe('372px'));
  expect(reveal).toHaveBeenCalledOnce();
  expect(document.activeElement).not.toBe(area);
  fireEvent.change(area, { target: { value: 'Сокращённый текст.' } });
  expect(area.style.height).toBe('172px');
  expect(reveal).toHaveBeenCalledOnce();
});

test('regeneration updates changed facts and undo preserves subsequent manual edits', async () => {
  vi.mocked(api).mockResolvedValue({ blocked: false });
  const { rerender } = render(<Editor />);
  submit();
  await waitFor(() => expect(field().value).toContain('92 000 ₽'));
  rerender(<Editor price="97000" />);
  expect(screen.getByText(/Данные объекта изменились/)).toBeTruthy();
  submit();
  await waitFor(() => expect(field().value).toContain('97 000 ₽'));
  expect(screen.queryByText(/Данные объекта изменились/)).toBeNull();
  fireEvent.change(heading(), { target: { value: 'Своё название' } });
  fireEvent.click(screen.getByRole('button', { name: 'Отменить генерацию' }));
  expect(field().value).toBe(original);
  expect(heading().value).toBe('Своё название');
});

test('failed or blocked checks cannot change the title or description', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({ blocked: true })
    .mockRejectedValueOnce(new Error('offline'));
  render(<Editor />);
  submit();
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Текст не прошёл проверку',
  );
  expect(field().value).toBe(original);
  expect(heading().value).toBe(facts.title);
  submit();
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Не удалось проверить',
  );
  expect(field().value).toBe(original);
  expect(heading().value).toBe(facts.title);
});

test('regenerating after a deal change uses the current mode before setting a price', async () => {
  vi.mocked(api).mockResolvedValue({ blocked: false });
  const { rerender } = render(<Editor price="" deal="sale" />);
  submit();
  await waitFor(() =>
    expect(field().value).toMatch(/^Продаётся двухкомнатная квартира /),
  );
  rerender(<Editor price="" deal="long_rent" />);
  submit();
  await waitFor(() =>
    expect(field().value).toMatch(/^Сдаётся двухкомнатная квартира /),
  );
  rerender(<Editor price="" deal="short_rent" />);
  submit();
  await waitFor(() =>
    expect(field().value).toMatch(/^Сдаётся посуточно двухкомнатная квартира /),
  );
  expect(field().value).not.toMatch(/₽|Продаётся/);
});

test.each(['title', 'description', 'facts', 'listing', 'deal'])(
  'a stale response cannot overwrite changes to %s',
  async (change) => {
    let finish!: () => void;
    vi.mocked(api).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ blocked: false });
      }),
    );
    const { rerender } = render(<Editor />);
    submit();
    if (change === 'title')
      fireEvent.change(heading(), { target: { value: 'Своё название' } });
    if (change === 'description')
      fireEvent.change(field(), {
        target: { value: 'Свой текст объявления.' },
      });
    if (change === 'facts') rerender(<Editor price="97000" />);
    if (change === 'deal') rerender(<Editor deal="sale" />);
    if (change === 'listing') rerender(<Editor listingId="listing-2" />);
    await act(async () => finish());
    expect(heading().value).toBe(
      change === 'title' ? 'Своё название' : facts.title,
    );
    expect(field().value).toBe(
      change === 'description' ? 'Свой текст объявления.' : original,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
  },
);
