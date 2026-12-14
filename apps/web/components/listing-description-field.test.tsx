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
    rooms: 2,
    floor: 11,
    floors: 17,
    metro: 'Проспект Вернадского',
    metro_walk_minutes: 9,
  },
};
function Editor({ price = facts.price, listingId = 'listing-1' } = {}) {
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
        facts={{ ...facts, price, title }}
        issue={null}
        value={value}
        disabled={false}
        onChange={setValue}
        onTitleChange={setTitle}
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

test('one secondary action checks both new fields before insertion and restores both originals', async () => {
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
  expect(heading().value).toBe('Двухкомнатная квартира 48 м²');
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
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть описание' }));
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

test.each(['title', 'description', 'facts', 'listing'])(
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
