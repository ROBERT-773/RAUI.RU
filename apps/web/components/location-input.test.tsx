import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import LocationInput from './location-input';

vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(cleanup);

test('a regional city suggestion is labelled by name and submits its original locality', async () => {
  vi.useFakeTimers();
  try {
    const full = 'пгт Белый Яр';
    vi.mocked(api)
      .mockResolvedValueOnce({ items: [full] })
      .mockResolvedValueOnce({ items: ['Белый Яр'] });
    const field = (region: string) => (
      <form>
        <LocationInput
          kind="city"
          name="locality"
          label="Город"
          region={region}
        />
      </form>
    );
    const { rerender } = render(field('khanty_mansi'));
    const input = screen.getByLabelText<HTMLInputElement>('Город');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Белый Яр' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180);
    });
    expect(api).toHaveBeenCalledWith(
      'v1/search/locations?' +
        new URLSearchParams({
          kind: 'city',
          q: 'Белый Яр',
          regionCode: 'khanty_mansi',
        }),
    );
    const option = input.list!.options[0]!;
    expect(option.label).toBe('Белый Яр (пгт)');
    expect(option.value).toBe(full);
    expect(new FormData(input.form!).get('locality')).toBe('Белый Яр');
    fireEvent.change(input, { target: { value: option.value } });
    expect(new FormData(input.form!).get('locality')).toBe(full);
    fireEvent.change(input, { target: { value: 'Белый Яр' } });
    rerender(field('khakassia'));
    expect(input.list!.options.length).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180);
    });
    expect(input.list!.options[0]!.value).toBe('Белый Яр');
  } finally {
    vi.resetAllMocks();
    vi.useRealTimers();
  }
});

test('scopes metro options and their line names to the selected region', () => {
  const input = (region: string) => (
    <LocationInput kind="metro" name="metro" label="Метро" region={region} />
  );
  const { rerender } = render(input('moscow'));
  const search = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Метро',
  });
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: 'Арбатская' } });
  expect(screen.getAllByRole('button', { name: /Арбатская/ })).toHaveLength(2);
  rerender(input('saint_petersburg'));
  expect(search.value).toBe('');
  expect(screen.queryByRole('button', { name: /Арбатская/ })).toBeNull();
  fireEvent.change(search, { target: { value: 'Авто' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Автово · Кировско-Выборгская' }),
  );
  expect(search.value).toBe('Автово');
  expect(screen.queryByRole('list', { name: 'Станции метро' })).toBeNull();
  expect(api).not.toHaveBeenCalled();
});
