import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RegionChoice } from '../lib/region-route';

const regions = [
  { code: 'kirov', name: 'Кировская область' },
  { code: 'leningrad', name: 'Ленинградская область' },
  { code: 'saint_petersburg', name: 'Санкт-Петербург' },
  { code: 'kaluga', name: 'Калужская область' },
  { code: 'moscow_oblast', name: 'Московская область' },
  { code: 'moscow', name: 'Москва' },
];
const directory = {
  cities: {
    kirov: ['Кирово-Чепецк', 'Киров'],
    kaluga: ['Киров', 'Калуга'],
    leningrad: ['Кировск'],
    moscow_oblast: ['Королёв', 'Химки'],
  },
};
const current = { code: 'moscow_oblast', locality: 'Химки' };
const load = vi.fn<typeof fetch>();
const nativeDialog = Object.getOwnPropertyDescriptors(
  HTMLDialogElement.prototype,
);

beforeEach(() => {
  // Each test imports a fresh chooser. A previously resolved directory must
  // never turn a loading or retry test into a cache hit.
  vi.resetModules();
  vi.stubGlobal(
    'fetch',
    load.mockReset().mockImplementation(async () => Response.json(directory)),
  );
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const method of ['showModal', 'close'] as const) {
    const descriptor = nativeDialog[method];
    if (descriptor)
      Object.defineProperty(HTMLDialogElement.prototype, method, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method);
  }
});

async function openChooser(choice: RegionChoice = { code: 'moscow' }) {
  const { default: RegionChooser } = await import('./region-chooser');
  const apply = vi.fn<(place: RegionChoice) => void>();
  const dismiss = vi.fn();
  const view = render(
    <RegionChooser
      regions={regions}
      current={choice}
      onApply={apply}
      onDismiss={dismiss}
    />,
  );
  const dialog = screen.getByRole('dialog', { name: 'Выбрать регион' });
  const input = within(dialog).getByRole('searchbox', {
    name: 'Город или регион',
  });
  const search = (value: string) =>
    fireEvent.change(input, { target: { value } });
  const button = (name: string | RegExp) =>
    within(dialog).getByRole('button', { name });
  const group = (name: string) =>
    within(within(dialog).getByRole('region', { name }));
  return {
    apply,
    dismiss,
    dialog,
    input,
    search,
    button,
    group,
    unmount: view.unmount,
  };
}

test('groups popular cities and regions, promotes the current region and filters aliases', async () => {
  const { group, search, button, apply } = await openChooser({ code: 'kirov' });
  expect(group('Популярные города').getAllByRole('button')).toEqual([
    button('Москва'),
    button('Санкт-Петербург'),
  ]);
  expect(group('Популярные регионы').getAllByRole('button')).toEqual([
    button('Московская область'),
    button('Ленинградская область'),
  ]);
  expect(group('Остальные регионы').getAllByRole('button')[0]).toBe(
    button('Кировская область'),
  );
  search(' мСк ');
  expect(group('Города').getAllByRole('button')).toEqual([button('Москва')]);
  search('СПБ');
  expect(group('Города').getAllByRole('button')).toEqual([
    button('Санкт-Петербург'),
  ]);
  search('Санкт   Петербург');
  fireEvent.click(button('Санкт-Петербург'));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button('Применить'));
  expect(apply).toHaveBeenCalledExactlyOnceWith({ code: 'saint_petersburg' });
});

test('same-name cities have distinct parents and a region choice drops the locality', async () => {
  const { group, search, button, apply } = await openChooser(current);
  expect(button(/Химки.*Московская область/).getAttribute('aria-pressed')).toBe(
    'true',
  );
  search('Киров');
  const kaluga = await screen.findByRole('button', {
    name: /^Киров\s*Калужская область$/,
  });
  const kirov = button(/^Киров\s*Кировская область$/);
  const cityResults = group('Города').getAllByRole('button');
  expect(cityResults.slice(0, 2)).toEqual(
    expect.arrayContaining([kaluga, kirov]),
  );
  expect(cityResults).toContain(button(/Кирово-Чепецк/));
  const oblast = group('Области и регионы').getByRole('button', {
    name: 'Кировская область',
  });
  fireEvent.click(kirov);
  expect(kirov.getAttribute('aria-pressed')).toBe('true');
  expect(kaluga.getAttribute('aria-pressed')).toBe('false');
  expect(oblast.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(oblast);
  expect(kirov.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(button('Применить'));
  expect(apply).toHaveBeenCalledExactlyOnceWith({ code: 'kirov' });
});

test('Enter in search selects the matching city with its canonical spelling and waits for Apply', async () => {
  const user = userEvent.setup();
  const { input, search, button, apply } = await openChooser();
  input.focus();
  search('  коРОлев ');
  const result = await screen.findByRole('button', {
    name: /Королёв.*Московская область/,
  });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(result.getAttribute('aria-pressed')).toBe('false');
  await user.keyboard('{Enter}');
  expect(result.getAttribute('aria-pressed')).toBe('true');
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button('Применить'));
  expect(apply).toHaveBeenCalledExactlyOnceWith({
    code: 'moscow_oblast',
    locality: 'Королёв',
  });
});

test('arrow keys move through the results and back to search, Enter chooses the focused namesake', async () => {
  const user = userEvent.setup();
  const { input, search, button, apply } = await openChooser();
  input.focus();
  search('киров');
  const first = await screen.findByRole('button', {
    name: /^Киров\s*Кировская область$/,
  });
  const second = button(/^Киров\s*Калужская область$/);
  await user.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(first);
  await user.keyboard('{ArrowUp}');
  expect(document.activeElement).toBe(input);
  await user.keyboard('{ArrowDown}{ArrowDown}');
  expect(document.activeElement).toBe(second);
  await user.keyboard('{Enter}');
  expect(second.getAttribute('aria-pressed')).toBe('true');
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button('Применить'));
  expect(apply).toHaveBeenCalledExactlyOnceWith({
    code: 'kaluga',
    locality: 'Киров',
  });
});

test.each(['Закрыть без изменений', 'Отмена', 'cancel', 'backdrop'])(
  'discards the pending selection on %s',
  async (action) => {
    const { dialog, button, apply, dismiss } = await openChooser(current);
    fireEvent.click(button('Москва'));
    expect(button('Москва').getAttribute('aria-pressed')).toBe('true');
    if (action === 'cancel')
      fireEvent(dialog, new Event('cancel', { cancelable: true }));
    else if (action === 'backdrop') fireEvent.click(dialog);
    else fireEvent.click(button(action));
    expect(dismiss).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
  },
);

test('clearing an empty search result preserves the city until the whole country is applied', async () => {
  const { input, search, button, apply } = await openChooser(current);
  search('Несуществующий город');
  await screen.findByText(/Ничего не найдено/);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button('Очистить поиск'));
  expect(document.activeElement).toBe(input);
  expect((input as HTMLInputElement).value).toBe('');
  expect(button(/Химки.*Московская область/).getAttribute('aria-pressed')).toBe(
    'true',
  );
  fireEvent.click(button('Вся Россия'));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button('Применить'));
  expect(apply).toHaveBeenCalledExactlyOnceWith({ code: '' });
});

test('a late response from a closed chooser cannot populate the next chooser', async () => {
  let finish!: (response: Response) => void;
  load.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const first = await openChooser();
  first.unmount();
  expect(load.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => finish(Response.json({ cities: {} })));

  const next = await openChooser();
  next.search('Химки');
  await screen.findByRole('button', { name: /Химки.*Московская область/ });
  expect(load).toHaveBeenCalledTimes(2);
});

test('failed city request retries without clearing the search or changing the selection', async () => {
  let complete!: (response: Response) => void;
  load
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
  const { input, search, button, apply } = await openChooser();
  search('Химки');
  await screen.findByText(/Не удалось загрузить список городов/);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(load).toHaveBeenCalledTimes(1);
  fireEvent.click(button('Повторить'));
  expect(screen.getByRole('status').textContent).toContain('Ищем города');
  expect((input as HTMLInputElement).value).toBe('Химки');
  expect(load).toHaveBeenCalledTimes(2);
  expect(load).toHaveBeenLastCalledWith(
    '/data/cities.json',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  await act(async () => complete(Response.json(directory)));
  const found = await screen.findByRole('button', {
    name: /Химки.*Московская область/,
  });
  expect(found.getAttribute('aria-pressed')).toBe('false');
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(found);
  fireEvent.click(button('Применить'));
  expect(apply).toHaveBeenCalledExactlyOnceWith(current);
});
