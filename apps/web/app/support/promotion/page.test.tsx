import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { publicPromotionTariffs } from '../../../lib/server';
import PromotionTariffsPage from './page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'promotion-test' }),
}));
vi.mock('../../../lib/server', () => ({
  publicPromotionTariffs: vi.fn(),
  site: 'https://portal.example',
}));
afterEach(cleanup);

test('shows matching live bonus terms and explains publication renewal separately', async () => {
  vi.mocked(publicPromotionTariffs).mockResolvedValue({
    starterBalance: 10000,
    offers: [
      { kind: 'bump', cost: 50, cooldownHours: 24 },
      { kind: 'highlight', cost: 100, durationHours: 168 },
      { kind: 'showcase', cost: 300, durationHours: 168 },
    ],
  });
  render(await PromotionTariffsPage());
  expect(screen.getByText(/10\s000 бонусов/)).toBeTruthy();
  expect(screen.getByText(/разово поднимет.*сначала новые/i)).toBeTruthy();
  expect(screen.getAllByText(/на 7 дней/i)).toHaveLength(2);
  expect(screen.getByText(/зачем продлевать публикацию/i)).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: /перейти в.*мои объявления/i })
      .getAttribute('href'),
  ).toBe('/account/listings');
});

test('keeps the guide visible when the live tariff catalog is unavailable', async () => {
  vi.mocked(publicPromotionTariffs).mockResolvedValue(null);
  render(await PromotionTariffsPage());
  expect(screen.getByText(/тарифы временно недоступны/i)).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: 'Как запустить продвижение' }),
  ).toBeTruthy();
  expect(screen.queryByText(/100 бонусов/)).toBeNull();
});
