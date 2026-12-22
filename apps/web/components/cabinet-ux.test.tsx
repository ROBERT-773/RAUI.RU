import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import { InventoryListingFilters } from './cabinet-listing-filters';
import { ListingComparison } from './listing-comparison';
import ListingSummary from './listing-summary';
import PartnerClients from './partner-clients';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const flat = {
  id: 'flat',
  address: 'Мытищи',
  title: 'Квартира',
  category: 'apartment',
  price: 13250000,
  deal_type: 'sale',
  attributes: { area: '59.3', rooms: 2, floor: 5 },
};

function row(label: string) {
  const tr = screen.getByRole('rowheader', { name: label }).closest('tr')!;
  return within(tr)
    .getAllByRole('cell')
    .map((cell) => cell.textContent?.replace(/\s+/g, ' '));
}

test('comparison uses Russian prices, comparable parameters and restores the sole remaining listing', () => {
  const room = {
    ...flat,
    id: 'room',
    title: 'Комната 15.5 м²',
    category: 'room',
    deal_type: 'long_rent',
    price: 30000,
    attributes: { area: 59.3, room_area: 15, floor: 5 },
  };
  const { rerender } = render(<ListingComparison items={[flat, room]} />);
  expect(screen.getByText('Комната 15,5 м²')).toBeTruthy();
  expect(row('Цена')).toEqual(['13 250 000 ₽', '30 000 ₽ / мес.']);
  expect(row('Цена за м²')).toEqual(['223 440 ₽', '2 000 ₽ / мес.']);
  expect(row('Площадь, м²')).toEqual(['59,3', '59,3']);
  expect(row('Площадь комнаты, м²')).toEqual(['Не указано', '15']);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Только различия' }));
  expect(screen.queryByText('Этаж')).toBeNull();
  expect(screen.queryByText('Площадь, м²')).toBeNull();
  expect(row('Цена за м²')).toHaveLength(2);
  rerender(<ListingComparison items={[flat]} />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(row('Этаж')).toEqual(['5']);
});

test('comparison handles missing areas, identical rows, commerce and zero deposits', () => {
  const office = {
    ...flat,
    category: 'commercial',
    price: 40000,
    deal_type: 'long_rent',
    attributes: {
      area: 0,
      commercial_property_type: 'Офис',
      commercial_has_parking: false,
      rent_deposit: 0,
    },
  };
  render(<ListingComparison items={[office, { ...office, id: 'second' }]} />);
  expect(row('Цена за м²')).toEqual(['Не указано', 'Не указано']);
  expect(row('Парковка на объекте')).toEqual(['Нет', 'Нет']);
  expect(row('Залог, ₽')).toEqual(['0', '0']);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Только различия' }));
  expect(screen.getByRole('status').textContent).toContain('Различий');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Только различия' }));
  expect(row('Тип коммерческого помещения')).toEqual(['Офис', 'Офис']);
});

test('draft count is explicitly server-only and continues filtering the inventory', async () => {
  vi.mocked(api).mockResolvedValue({
    active: 2,
    drafts: 0,
    removed: 0,
    archived: 0,
    needsAction: 0,
    sale: 2,
    rent: 0,
    total: 2,
  });
  const onFilter = vi.fn();
  render(<ListingSummary onFilter={onFilter} />);
  const drafts = await screen.findByRole('button', { name: 'Черновики 0' });
  expect(within(drafts).getByText('на сервере')).toBeTruthy();
  expect(drafts.getAttribute('aria-description')).toContain('на сервере');
  fireEvent.click(drafts);
  expect(onFilter).toHaveBeenCalledWith('status=draft');
});

test('filter close control dismisses without changing selections', async () => {
  const onSearch = vi.fn();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  render(
    <InventoryListingFilters
      filters="status=published"
      disabled={false}
      onSearch={onSearch}
      view="table"
      onViewChange={vi.fn()}
    />,
  );
  const trigger = screen.getByRole('button', { name: /Фильтры/ });
  fireEvent.click(trigger);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Закрыть фильтры' }),
  );
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(onSearch).not.toHaveBeenCalled();
});

test('same address and different listings stay selectable, duplicate ids merge and the correct id is saved', async () => {
  const original = { ...flat, id: 'first' };
  const rental = {
    ...flat,
    id: 'second',
    price: '50000.00',
    deal_type: 'long_rent',
  };
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/account/clients/listings'
      ? { items: [original, original, rental], cursor: null }
      : { items: [], cursor: null },
  );
  render(<PartnerClients />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Добавить клиента' }),
  );
  const radios = await screen.findAllByRole('radio');
  expect(radios).toHaveLength(2);
  expect(
    screen.getByRole('radio', { name: /Продажа · 13\s250\s000\s₽.*ID first/ }),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole('radio', {
      name: /Долгосрочная аренда · 50\s000\s₽ \/ мес\..*ID second/,
    }),
  );
  fireEvent.change(screen.getByLabelText('ФИО клиента'), {
    target: { value: 'Пример' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  expect(api).toHaveBeenCalledWith(
    'v1/account/clients/work',
    'POST',
    expect.objectContaining({ listingId: 'second' }),
  );
});
