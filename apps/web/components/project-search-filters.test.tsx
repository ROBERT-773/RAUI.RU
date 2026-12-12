import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import AdvancedFilters from './advanced-filters';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const developer = {
  id: 'dev-1',
  name: 'Парк',
  locality: 'Москва',
  regionCode: 'moscow',
};
const complex = {
  id: 'complex-1',
  name: 'Панорама',
  locality: 'Москва',
  regionCode: 'moscow',
  developerId: developer.id,
  developerName: developer.name,
};

function renderFilters(deal = 'sale', category = 'apartment', saved = false) {
  return render(
    <form aria-label="Поиск">
      <AdvancedFilters
        category={category}
        dealDraft={deal}
        definition={{
          regionCode: 'moscow',
          ...(saved && { developerId: developer.id, complexId: complex.id }),
        }}
      />
    </form>,
  );
}

function mockLookups() {
  vi.mocked(api).mockImplementation(async (path) => {
    if (!path.startsWith('v1/search/projects?')) return [];
    const params = new URLSearchParams(path.split('?')[1]);
    if (params.get('kind') === 'developer')
      return {
        items: params.has('id')
          ? [developer]
          : [developer, { ...developer, id: 'dev-2', locality: 'Троицк' }],
      };
    return { items: [complex] };
  });
}

test('chooses a developer by keyboard and a complex by touch and clears both by developer', async () => {
  mockLookups();
  renderFilters();
  const form = screen.getByRole<HTMLFormElement>('form', { name: 'Поиск' });
  const developerInput = screen.getByLabelText('Застройщик');
  developerInput.focus();
  fireEvent.change(developerInput, {
    target: { value: 'П' },
  });
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path.startsWith('v1/search/projects?')),
  ).toBe(false);
  fireEvent.change(developerInput, {
    target: { value: 'Па' },
  });
  expect(
    await screen.findByRole('button', { name: 'Парк · Троицк' }),
  ).toBeTruthy();
  const developerOption = screen.getByRole('button', { name: 'Парк · Москва' });
  const keyboard = userEvent.setup();
  await keyboard.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(developerOption);
  await keyboard.keyboard('{Enter}');
  expect(new FormData(form).get('developerId')).toBe(developer.id);

  const complexInput = screen.getByLabelText('ЖК');
  complexInput.focus();
  fireEvent.change(complexInput, { target: { value: 'Па' } });
  const complexOption = await screen.findByRole('button', {
    name: 'Панорама · Москва · Парк',
  });
  const down = new MouseEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  Object.defineProperties(down, {
    isPrimary: { value: true },
    pointerType: { value: 'touch' },
  });
  fireEvent(complexOption, down);
  expect(down.defaultPrevented).toBe(false);
  fireEvent.pointerCancel(complexOption, { pointerType: 'touch' });
  expect(new FormData(form).get('complexId')).toBe('');
  fireEvent.pointerDown(complexOption, { pointerType: 'touch' });
  fireEvent.pointerUp(complexOption, { pointerType: 'touch' });
  const activation = new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  fireEvent(complexOption, activation);
  expect(activation.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(complexInput);
  fireEvent.click(complexOption);
  expect(new FormData(form).get('complexId')).toBe(complex.id);
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) =>
        /kind=complex.*developerId=dev-1/.test(path),
      ),
  ).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Очистить застройщика' }));
  expect(new FormData(form).get('developerId')).toBe('');
  expect(new FormData(form).get('complexId')).toBe('');
});

test('restores names for saved filters and clears their values on form reset', async () => {
  mockLookups();
  renderFilters('sale', 'new_build', true);
  await screen.findByText('Парк · Москва');
  await screen.findByText('Панорама · Москва · Парк');
  const form = screen.getByRole<HTMLFormElement>('form', { name: 'Поиск' });
  expect(new FormData(form).get('complexId')).toBe(complex.id);
  fireEvent.reset(form);
  await waitFor(() => expect(new FormData(form).get('complexId')).toBe(''));
  expect(new FormData(form).get('developerId')).toBe('');
  expect(screen.getByLabelText('Застройщик')).toBeTruthy();
});

test.each([
  ['sale', 'house'],
  ['long_rent', 'apartment'],
] as const)('leaves project filters out of %s / %s', (deal, category) => {
  mockLookups();
  renderFilters(deal, category);
  expect(screen.queryByLabelText('Застройщик')).toBeNull();
});
