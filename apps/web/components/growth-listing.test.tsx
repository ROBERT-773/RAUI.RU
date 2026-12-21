import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import MoveInCalculator from './move-in-calculator';
import ConfirmAvailability from './confirm-availability';
import ListingPublicSummary from './listing-public-summary';
import { api } from '../lib/client';
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../lib/client', () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
test.each([
  ['32768.70', 15, '37 684,01 ₽'],
  ['50000.02', 75, '87 500,04 ₽'],
])(
  'rounds half a kopeck once for %s at %s percent',
  (rent, commission, expected) => {
    const rentalTerms = {
      prepayment: '1 месяц' as const,
      deposit: 0,
      commission,
    };
    render(<MoveInCalculator rent={String(rent)} terms={rentalTerms} />);
    expect(answer()).toContain(expected);
  },
);
test('never displays a rounded approximation beyond kopeck precision', () => {
  const rentalTerms = {
    prepayment: '1 месяц' as const,
    deposit: 50000,
    commission: 25,
  };
  const huge = 99999999999999;
  const { container } = render(
    <>
      <MoveInCalculator rent={String(huge)} terms={rentalTerms} />
      <ListingPublicSummary
        listing={{
          category: 'apartment',
          deal_type: 'long_rent',
          price: huge,
          rentalTerms,
        }}
      />
    </>,
  );
  expect(container.textContent).toContain('Точную сумму рассчитать нельзя');
  expect(container.textContent).toContain(
    'Сумма при заселении требует уточнения',
  );
});
test('preserves server precision when editing a different field', () => {
  render(
    <MoveInCalculator
      rent="50000"
      terms={{ prepayment: '1 месяц', deposit: 0, commission: 12.345 }}
    />,
  );
  expect(answer()).toContain('56 172,5 ₽');
  edit('Залог, ₽', '10000');
  expect(answer()).toContain('66 172,5 ₽');
});
const listing = {
  price: 50000,
  category: 'apartment',
  deal_type: 'long_rent',
  rentalTerms: {
    commission: 50,
    deposit: 20000,
    prepayment: '2 месяца' as const,
  },
};
test.each([
  ['owner', 'Собственник'],
  ['agent', 'Агент'],
  ['agency', 'Агентство'],
])('SSR role %s, explicit confirmation and budget', (seller_type, label) => {
  const html = renderToStaticMarkup(
    <ListingPublicSummary
      listing={{
        ...listing,
        seller_type,
        availabilityConfirmedAt: '2026-12-20T22:00:00Z',
      }}
    />,
  ).replace(/\s/g, ' ');
  expect(html).toContain(label);
  expect(html).toContain('21.12.2026');
  expect(html).toContain('145 000 ₽');
  expect(html).toContain('без ЖКУ');
});
test('missing values do not invent confirmation, a zero or a fee exemption', () => {
  const { container } = render(
    <ListingPublicSummary
      listing={{
        ...listing,
        rentalTerms: { prepayment: '1 месяц', deposit: 0 },
        availabilityConfirmedAt: 'bad',
      }}
    />,
  );
  expect(container.textContent).toMatch(/требует уточнения/);
  expect(container.textContent).toContain('пока не подтверждена');
  expect(container.textContent).not.toMatch(/Без комиссии|0 ₽/);
});
test.each([
  ['sale', 'apartment'],
  ['short_rent', 'apartment'],
  ['long_rent', 'commercial'],
  ['long_rent', 'parking'],
  ['long_rent', 'land'],
])('no move-in projection on %s %s', (deal_type, category) => {
  const { container } = render(
    <ListingPublicSummary
      listing={{ ...listing, deal_type, category, moveInAmount: 10 }}
    />,
  );
  expect(container.textContent).not.toMatch(/заселении/);
});
const edit = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const answer = () =>
  document.querySelector('output')?.textContent?.replace(/\s/g, ' ');
test('estimate accepts unknown data, percent and fixed fees, restores original without sending', () => {
  render(<MoveInCalculator rent="50000" />);
  expect(answer()).toContain('Уточните');
  edit('Предоплата', '1 месяц');
  edit('Залог, ₽', '20 000');
  edit('Комиссия арендатора', '50');
  expect(answer()).toContain('95 000 ₽');
  edit('Комиссия арендатора', '101');
  expect(answer()).not.toContain('при заселении');
  edit('Единица комиссии', '₽');
  expect(answer()).toContain('Уточните');
  edit('Комиссия арендатора', '2 500,50');
  expect(answer()).toContain('72 500,5 ₽');
  edit('Залог, ₽', '-1');
  expect(answer()).toContain('Уточните');
  fireEvent.click(screen.getByText('Вернуть условия объявления'));
  expect(answer()).toContain('Уточните');
  expect(api).not.toHaveBeenCalled();
});
test('fee paid by owner, terms restored after user edits', () => {
  render(
    <MoveInCalculator
      rent="50000"
      terms={{ ...listing.rentalTerms, commissionPayer: 'owner' }}
    />,
  );
  expect(answer()).toContain('По объявлению · 120 000 ₽');
  edit('Предоплата', '3 месяца');
  expect(answer()).toContain('Ваш пример · 170 000 ₽');
  fireEvent.click(screen.getByText('Вернуть условия объявления'));
  expect(answer()).toContain('120 000 ₽');
});
test('author action is explicit, reuses key on retry, refreshes only on success', async () => {
  vi.mocked(api)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ availabilityConfirmedAt: '2026-12-21T12:00:00Z' });
  render(<ConfirmAvailability version={4} id="unit" />);
  const btn = screen.getByRole('button');
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(btn);
  await screen.findByText(/Не удалось подтвердить/);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(btn);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api).mock.calls[0]).toEqual([
    'v1/listings/unit/confirm-availability',
    'POST',
    { version: 4 },
    { idempotencyKey: expect.any(String) },
  ]);
  expect(vi.mocked(api).mock.calls[1]).toEqual(vi.mocked(api).mock.calls[0]);
});
