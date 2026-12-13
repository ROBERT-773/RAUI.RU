import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import BonusHighlightBadge from './bonus-highlight-badge';
import {
  AccountPromotionBalance,
  formatBonusCredits,
  useListingPromotions,
} from './listing-promotion';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

const request = vi.mocked(api);
const creditsPath = 'v1/account/promotion-credits';
const offers = [
  { kind: 'bump', cost: 50, cooldownHours: 24 },
  { kind: 'highlight', cost: 100, durationHours: 168 },
  { kind: 'showcase', cost: 300, durationHours: 168 },
];

function PromotionHarness() {
  const { controls, dialog } = useListingPromotions(true, vi.fn());
  return (
    <>
      {controls && (
        <>
          <p>{formatBonusCredits(controls.balance)}</p>
          <p>{controls.notice}</p>
          <button
            type="button"
            onClick={() => controls.open({ id: 'listing', title: 'Квартира' })}
          >
            Продвинуть
          </button>
        </>
      )}
      {dialog}
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  request.mockReset();
});

test('confirms the selected price and safely retries an uncertain activation', async () => {
  let answer: ((value: unknown) => void) | undefined;
  const activated = {
    listingId: 'listing',
    kind: 'highlight',
    balance: 9900,
    startedAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 604_800_000).toISOString(),
  };
  request.mockResolvedValueOnce({ balance: 10000, offers, recent: [] });
  request.mockRejectedValueOnce(new Error('Network failed after send'));
  request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  render(<PromotionHarness />);

  fireEvent.click(await screen.findByRole('button', { name: 'Продвинуть' }));
  const dialog = within(
    screen.getByRole('dialog', { name: 'Продвижение объявления' }),
  );
  expect(dialog.getByText('Квартира')).toBeTruthy();
  expect(
    dialog.getByText(/Крупная карточка на главной региона на 7 дней/),
  ).toBeTruthy();
  expect(
    (dialog.getByRole('button', { name: 'Подтвердить' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(dialog.getByRole('radio', { name: /^Выделить/ }));
  fireEvent.click(dialog.getByRole('button', { name: 'Списать 100 бонусов' }));
  expect((await dialog.findByRole('alert')).textContent).toContain(
    'Повторите попытку',
  );
  const fields = [
    creditsPath + '/activate',
    'POST',
    { listingId: 'listing', kind: 'highlight' },
  ];
  const firstAttempt = request.mock.calls[1];
  expect(firstAttempt?.slice(0, 3)).toEqual(fields);
  expect(firstAttempt?.[3]).toMatchObject({
    requireSession: true,
    idempotencyKey: expect.any(String),
  });

  fireEvent.click(dialog.getByRole('button', { name: 'Списать 100 бонусов' }));
  expect(request.mock.calls[2]).toEqual(firstAttempt);
  fireEvent.submit(
    dialog.getByRole('button', { name: 'Подтверждаем…' }).closest('form')!,
  );
  expect(request).toHaveBeenCalledTimes(3);
  await act(async () => answer?.(activated));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText(/9\s900 бонусов/)).toBeTruthy();
  expect(screen.getByText(/Объявление выделено до/)).toBeTruthy();
});

test('uses the latest status of the selected listing and shows an insufficient balance', async () => {
  const day = 86_400_000;
  const now = Date.now();
  request.mockResolvedValue({
    balance: 200,
    offers,
    recent: [
      {
        listingId: 'listing',
        kind: 'highlight',
        startedAt: new Date(now - 8 * day).toISOString(),
        endsAt: new Date(now - day).toISOString(),
      },
      {
        listingId: 'listing',
        kind: 'highlight',
        startedAt: new Date(now - day).toISOString(),
        endsAt: new Date(now + 6 * day).toISOString(),
      },
      {
        listingId: 'other',
        kind: 'bump',
        startedAt: new Date(now - 1000).toISOString(),
        endsAt: new Date(now - 1000).toISOString(),
      },
    ],
  });
  render(<PromotionHarness />);
  fireEvent.click(await screen.findByRole('button', { name: 'Продвинуть' }));
  expect(
    (screen.getByRole('radio', { name: /^Выделить/ }) as HTMLInputElement)
      .disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole('radio', {
        name: /^Витрина на главной/,
      }) as HTMLInputElement
    ).disabled,
  ).toBe(true);
  expect(
    (screen.getByRole('radio', { name: /^Поднять/ }) as HTMLInputElement)
      .disabled,
  ).toBe(false);
  expect(screen.getByText('Недостаточно бонусов')).toBeTruthy();
  expect(request).toHaveBeenCalledExactlyOnceWith(creditsPath);
});

test('shows bonuses separately in the wallet', async () => {
  request.mockResolvedValue({ balance: 10000, offers, recent: [] });
  render(<AccountPromotionBalance />);
  const panel = within(
    await screen.findByRole('region', { name: 'Бонусы за продвижение' }),
  );
  expect(panel.getByText(/10\s000 бонусов/)).toBeTruthy();
  expect(
    panel
      .getByRole('link', { name: 'Перейти к моим объявлениям' })
      .getAttribute('href'),
  ).toBe('/account/listings');
  expect(
    panel
      .getByRole('link', { name: 'Тарифы и подсказки' })
      .getAttribute('href'),
  ).toBe('/support/promotion');
});

test('removes the public badge at the end of the highlight', () => {
  vi.useFakeTimers();
  const until = new Date(Date.now() + 1200).toISOString();
  render(<BonusHighlightBadge until={until} />);
  expect(screen.getByText('Выделено')).toBeTruthy();
  act(() => vi.advanceTimersByTime(1200));
  expect(screen.queryByText('Выделено')).toBeNull();
});
