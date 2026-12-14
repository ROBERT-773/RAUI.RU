import { useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import ListingDescriptionField from './listing-description-field';

vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
function Editor({ price = facts.price, title = facts.title } = {}) {
  const [value, setValue] = useState(original);
  return (
    <ListingDescriptionField
      listingId="listing-1"
      facts={{ ...facts, price, title }}
      issue={null}
      value={value}
      disabled={false}
      onChange={setValue}
      onTitleChange={() => {}}
      warningId={undefined}
    />
  );
}
const submit = () =>
  fireEvent.click(
    screen.getByRole('button', { name: /Сгенерировать ИИ-описание/ }),
  );
const waitForCopy = async () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1200);
  });
const field = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Описание' });

test('a checked copy can be copied, edited, and reverted without persisting the suggested text', async () => {
  vi.useFakeTimers();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  vi.mocked(api).mockResolvedValue({ blocked: false });
  render(<Editor />);
  const features = screen.getByRole('textbox', { name: 'Особенности объекта' });
  fireEvent.change(features, {
    target: { value: 'С мебелью, окна заменены, рядом парк' },
  });
  submit();
  expect(field().value).toBe(original);
  await waitForCopy();
  expect(field().value).toContain('48 м²');
  expect(field().value).toContain('Лобачевского');
  expect(field().value.toLowerCase()).toContain('окна заменены');
  expect(api).toHaveBeenCalledExactlyOnceWith(
    'v1/listings/content-check',
    'POST',
    { title: facts.title, description: field().value },
    expect.objectContaining({ requireSession: true }),
  );
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Скопировать описание' }),
    );
  });
  expect(writeText).toHaveBeenCalledWith(field().value);
  expect(
    screen.getByRole('button', { name: 'Скопировать описание' }).textContent,
  ).toContain('Скопировано');
  fireEvent.click(
    screen.getByRole('button', { name: 'Вернуть исходный текст' }),
  );
  expect(field().value).toBe(original);
  expect(
    screen.queryByRole('group', { name: 'Варианты заголовка' }),
  ).toBeNull();
});

test('changing price retires outdated titles and warns without overwriting the text', async () => {
  vi.useFakeTimers();
  vi.mocked(api).mockResolvedValue({ blocked: false });
  const { rerender } = render(<Editor />);
  submit();
  await waitForCopy();
  const titles = () =>
    screen.queryByRole('group', { name: 'Варианты заголовка' });
  const initial = field().value;
  expect(initial).toContain('92 000 ₽');
  rerender(<Editor title="Квартира с видом во двор" />);
  expect(titles()).toBeTruthy();
  rerender(<Editor price="97000" />);
  expect(titles()).toBeNull();
  expect(screen.getByText(/Данные объекта изменились/)).toBeTruthy();
  expect(field().value).toBe(initial);
  submit();
  await waitForCopy();
  expect(field().value).toContain('97 000 ₽');
  expect(screen.queryByText(/Данные объекта изменились/)).toBeNull();
  expect(titles()).toBeTruthy();
});

test('blocking the generated text or cancelling a stale response preserves the current field', async () => {
  vi.useFakeTimers();
  vi.mocked(api).mockResolvedValueOnce({ blocked: true });
  render(<Editor />);
  submit();
  await waitForCopy();
  expect(screen.getByRole('alert').textContent).toContain(
    'Описание не прошло проверку',
  );
  expect(field().value).toBe(original);
  submit();
  fireEvent.change(field(), { target: { value: 'Правка из предпросмотра.' } });
  await waitForCopy();
  expect(field().value).toBe('Правка из предпросмотра.');
  expect(api).toHaveBeenCalledOnce();
});
