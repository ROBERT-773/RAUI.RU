import type { SearchDefinition } from '@raui/types/product';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import SearchAddress from './search-address';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('../lib/client', () => ({ api: lookup }));

beforeEach(() => {
  vi.useFakeTimers();
  lookup.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  lookup.mockReset();
});

const address = (formatted: string) => ({
  formatted,
  locality: 'Химки',
  latitude: 55.89,
  longitude: 37.44,
});
const first = 'Химки, Лесная улица, 2';
const second = 'Химки, Лесная улица, 22';

async function advance(ms = 270) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setup(
  definition: SearchDefinition = {},
  regions?: { code: string; name: string }[],
) {
  const queryInput = createRef<HTMLInputElement>();
  const onSelect = vi.fn();
  const onSubmit = vi.fn();
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget).get('q'));
      }}
    >
      <SearchAddress
        definition={definition}
        regions={regions}
        queryInput={queryInput}
        onSelect={onSelect}
      />
      <button type="submit">Найти</button>
    </form>,
  );
  const input = screen.getByRole<HTMLInputElement>('combobox', {
    name: 'Поиск',
  });
  expect(queryInput.current).toBe(input);
  act(() => input.focus());
  const type = (value: string) =>
    fireEvent.change(input, { target: { value } });
  const key = (value: string) => fireEvent.keyDown(input, { key: value });
  return { input, onSelect, onSubmit, type, key };
}

function request(index = 0) {
  const [path, method] = lookup.mock.calls[index]!;
  expect(method ?? 'GET').toBe('GET');
  expect(path.split('?')[0]).toBe('v1/geo/catalogue-addresses');
  return new URLSearchParams(path.split('?')[1]);
}

test('an exact city match precedes a street and selects a structured locality', async () => {
  lookup.mockResolvedValue([address('Москва, Мытищинский проезд')]);
  const { type, key, onSelect, input } = setup({}, [
    { code: 'moscow_oblast', name: 'Московская область' },
    { code: 'moscow', name: 'Москва' },
  ]);
  type('мытищи');
  await advance();
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual(
    ['Мытищи · город, Московская область', 'Москва, Мытищинский проезд'],
  );
  key('ArrowDown');
  key('Enter');
  expect(input.value).toBe('Мытищи');
  expect(onSelect).toHaveBeenCalledWith({
    code: 'moscow_oblast',
    locality: 'Мытищи',
  });
});

test('debounces typing and scopes public suggestions to the selected city and region', async () => {
  const { type } = setup({
    regionCode: 'moscow_oblast',
    locality: 'Химки',
    price: { min: 100 },
  });
  type('  Ле  ');
  await advance();
  expect(lookup).not.toHaveBeenCalled();
  type('Лес');
  await advance(269);
  type('Лесная');
  await advance(269);
  expect(lookup).not.toHaveBeenCalled();
  await advance(1);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(Object.fromEntries(request())).toEqual({
    q: 'Лесная',
    locality: 'Химки',
    regionCode: 'moscow_oblast',
  });
});

test('accepts 3–150 characters for lookup and keeps longer free text for search', async () => {
  const { input, type, onSubmit } = setup();
  type('Лес');
  await advance();
  expect([...request()]).toEqual([['q', 'Лес']]);
  const text = 'Л'.repeat(150);
  type(text);
  await advance();
  expect(request(1).get('q')).toBe(text);
  type(text + 'я');
  await advance();
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(input.maxLength).toBe(200);
  fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
  expect(onSubmit).toHaveBeenCalledWith(text + 'я');
});

test('filters invalid and duplicate addresses before limiting the list to five choices', async () => {
  const exact = 'Л'.repeat(200);
  const names = [first, second, exact, 'Химки, Лесная, 4', 'Химки, Лесная, 5'];
  lookup.mockResolvedValueOnce(
    ['', '   ', exact + 'я', first, ...names, 'Химки, Лесная, 6'].map(address),
  );
  const { type, input } = setup();
  type('Лес');
  await advance();
  const list = screen.getByRole('listbox', { name: 'Адреса' });
  expect(input.getAttribute('aria-expanded')).toBe('true');
  expect(input.getAttribute('aria-controls')).toBe(list.id);
  expect(within(list).getAllByRole('option')).toHaveLength(5);
  for (const name of names)
    expect(within(list).getByRole('option', { name })).toBeTruthy();
});

test('a late response cannot replace newer suggestions or reopen cleared input', async () => {
  let complete!: (result: ReturnType<typeof address>[]) => void;
  const delayed = () =>
    new Promise<ReturnType<typeof address>[]>((resolve) => {
      complete = resolve;
    });
  lookup
    .mockImplementationOnce(delayed)
    .mockResolvedValueOnce([address(second)])
    .mockImplementationOnce(delayed);
  const { type } = setup();
  type('Лес');
  await advance();
  type('Лесная 22');
  await advance();
  expect(screen.getByRole('option', { name: second })).toBeTruthy();
  await act(async () => complete([address(first)]));
  expect(screen.queryByRole('option', { name: first })).toBeNull();
  expect(screen.getByRole('option', { name: second })).toBeTruthy();
  type('Лесная 2');
  await advance();
  type('');
  await act(async () => complete([address(first)]));
  await advance();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(3);
});

test('Enter picks the highlighted address once, with the selected value in the form', async () => {
  lookup.mockResolvedValueOnce([address(first), address(second)]);
  const { input, type, onSelect, onSubmit, key } = setup();
  type('Лес');
  await advance();
  key('ArrowDown');
  key('ArrowDown');
  const option = screen.getByRole('option', { name: second });
  expect(option.id).toBeTruthy();
  expect(input.getAttribute('aria-activedescendant')).toBe(option.id);
  expect(key('Enter')).toBe(false);
  await advance(600);
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(new FormData(input.form!).get('q')).toBe(second);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(1);
});

test('replacing a selected address with the previous term starts a fresh lookup', async () => {
  lookup.mockResolvedValue([address(first), address(second)]);
  const { input, type, key, onSelect } = setup();
  type('Лес');
  await advance();
  key('ArrowDown');
  key('Enter');
  expect(input.value).toBe(first);
  expect(input.selectionStart).toBe(first.length);
  expect(input.selectionEnd).toBe(first.length);
  input.select();
  fireEvent.input(input, {
    inputType: 'insertFromPaste',
    target: { value: 'Лес' },
  });
  await advance();
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole('option')).toHaveLength(2);
  expect(onSelect).toHaveBeenCalledOnce();
});

test('click selects a suggestion without submitting twice or scheduling another lookup', async () => {
  lookup.mockResolvedValueOnce([address(first)]);
  const { input, type, onSelect, onSubmit } = setup();
  type('Лес');
  await advance();
  const option = screen.getByRole('option', { name: first });
  fireEvent.mouseDown(option);
  fireEvent.click(option);
  await advance(600);
  expect(input.value).toBe(first);
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(1);
});

test('Escape and blur dismiss suggestions without changing the query', async () => {
  lookup.mockResolvedValue([address(first)]);
  const { input, type, key, onSelect } = setup();
  type('Лес');
  await advance();
  key('ArrowDown');
  key('Escape');
  expect(input.value).toBe('Лес');
  expect(input.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('listbox')).toBeNull();
  type('Лесн');
  await advance();
  expect(screen.getByRole('listbox')).toBeTruthy();
  act(() => input.blur());
  await advance();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(input.value).toBe('Лесн');
  expect(onSelect).not.toHaveBeenCalled();
});

test('empty results and a failed lookup leave the ordinary search available', async () => {
  lookup.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('Offline'));
  const { type, key, onSelect, onSubmit } = setup();
  for (const text of ['квартира', 'квартира у парка']) {
    type(text);
    await advance();
    expect(screen.queryByRole('option')).toBeNull();
    expect(key('Enter')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
    expect(onSubmit).toHaveBeenLastCalledWith(text);
  }
  expect(onSelect).not.toHaveBeenCalled();
});
