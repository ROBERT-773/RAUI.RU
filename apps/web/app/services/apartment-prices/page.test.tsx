import {
  cleanup,
  render,
  screen,
  fireEvent,
  act,
} from '@testing-library/react';
import { api } from '../../../lib/client';
import ApartmentPrices from '../../../components/apartment-prices';
import { afterEach, expect, test, vi } from 'vitest';
import { site } from '../../../lib/server';
import Page, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'prices-test' }),
}));

test('Оценка квартиры сохраняет адрес, превью ссылки и разметку', async () => {
  const { container } = render(
    await Page({ searchParams: Promise.resolve({}) }),
  );
  const url = site + '/services/apartment-prices';
  expect(metadata.title).toBeTruthy();
  expect(metadata.description).toContain('диапазон цен');
  expect(metadata.alternates?.canonical).toBe(url);
  expect(metadata.openGraph).toMatchObject({
    type: 'website',
    title: metadata.title,
    description: metadata.description,
    url,
    locale: 'ru_RU',
    images: [{ url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' }],
  });
  const ld = container.querySelectorAll('script[type="application/ld+json"]');
  expect(ld).toHaveLength(1);
  expect(ld[0]?.getAttribute('nonce')).toBe('prices-test');
  expect(JSON.parse(ld[0]?.textContent ?? '{}')).toMatchObject({
    '@type': 'WebPage',
    name: metadata.title,
    description: metadata.description,
    url,
  });
});
vi.mock('../../../lib/client', async (load) => ({
  ...(await load<typeof import('../../../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function selectAddress() {
  vi.mocked(api).mockResolvedValueOnce([
    {
      formatted: 'Садовая, 7',
      locality: 'Киров',
      latitude: 58.6,
      longitude: 49.6,
    },
  ]);
  render(<ApartmentPrices />);
  const input = screen.getByLabelText('Адрес дома');
  fireEvent.change(input, { target: { value: 'Садовая' } });
  const suggestion = await screen.findByRole('button', { name: /Садовая/ });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(suggestion);
  fireEvent.click(suggestion);
  expect(document.activeElement).toBe(
    screen.getByLabelText('Количество комнат'),
  );
}
const set = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const calculate = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Рассчитать ориентир' }));

test('Проверяет поля только при попытке расчёта и принимает студию', async () => {
  await selectAddress();
  expect(screen.queryByRole('alert')).toBeNull();
  calculate();
  expect(screen.getByRole('alert').textContent).toContain('число комнат');
  set('Количество комнат', '0');
  expect(screen.queryByRole('alert')).toBeNull();
  for (const area of ['0', '10000,01', '3,456', '-1', '1e2']) {
    set('Общая площадь, м²', area);
    calculate();
    expect(screen.getByRole('alert').textContent).toContain('площадь');
  }
  expect(api).toHaveBeenCalledTimes(1);
  set('Общая площадь, м²', '32,45');
  vi.mocked(api).mockResolvedValueOnce({
    status: 'available',
    asOf: '2026-12-16',
    range: { low: 5500000, high: 7500000 },
    sampleSizeFloor: 5,
    search: { dealType: 'sale', category: 'apartment' },
  });
  calculate();
  const result = await screen.findByText(/Расчёт на/);
  expect(result.textContent).toContain('16 декабря 2026 г. В выборке');
  expect(api).toHaveBeenLastCalledWith(
    'v1/analytics/apartment-prices',
    'POST',
    { latitude: 58.6, longitude: 49.6, rooms: 0, area: 32.45 },
  );
  expect(screen.getByText(/от\s+5\s500\s000\s₽/)).toBeTruthy();
  set('Общая площадь, м²', '44');
  expect(screen.queryByText(/Расчёт на/)).toBeNull();
});

test('Один расчёт за раз, запоздалый результат не заменяет новые данные', async () => {
  await selectAddress();
  set('Количество комнат', '50');
  set('Общая площадь, м²', '10000');
  let done!: (v: unknown) => void;
  vi.mocked(api).mockReturnValueOnce(
    new Promise((resolve) => {
      done = resolve;
    }),
  );
  calculate();
  const pending = screen.getByRole('button', { name: 'Идёт расчёт…' });
  expect(pending.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(pending);
  expect(api).toHaveBeenCalledTimes(2);
  set('Количество комнат', '1');
  await act(async () => done({ status: 'insufficient', search: {} }));
  expect(screen.queryByText(/Недостаточно/)).toBeNull();
});
