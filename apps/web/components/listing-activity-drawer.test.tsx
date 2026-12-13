import { useState } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import ListingActivityDrawer from './listing-activity-drawer';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

const request = vi.mocked(api);
const title = 'Двухкомнатная квартира на Арбате';
const report = {
  schemaVersion: 1,
  windowDays: 14,
  period: { startDate: '2026-11-28', endDate: '2026-12-11' },
  daily: [
    { day: '2026-11-30', views: 27, contact_reveals: 1 },
    { day: '2026-12-11', views: 12, contact_reveals: 3 },
  ],
  totals: {
    views: 39,
    contactReveals: 4,
    favorites: 6,
    leads: 10,
    messages: 22,
  },
};

function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Статистика
      </button>
      {open && (
        <ListingActivityDrawer
          listingId="id/1"
          title={title}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

afterEach(() => {
  cleanup();
  request.mockReset();
  document.body.style.overflow = '';
  document.documentElement.style.overflow = '';
});

test('opens the actual report once and recomputes only period totals when switching the chart', async () => {
  request.mockResolvedValue(report);
  const user = userEvent.setup();
  render(<Example />);
  expect(request).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Статистика' }));
  const drawer = screen.getByRole('dialog', {
    name: 'Статистика объявления',
    description: title,
  });
  const view = within(drawer);
  expect(
    view.getByRole('heading', { name: 'Источники переходов' }),
  ).toBeTruthy();
  expect(
    view.getByText(
      'Для отдельных объявлений источники переходов пока не собираются.',
    ),
  ).toBeTruthy();
  const totals = within(
    await view.findByLabelText('Итого за выбранный период'),
  );
  expect(totals.getByText('39')).toBeTruthy();
  expect(totals.getByText('4')).toBeTruthy();
  await user.click(view.getByRole('button', { name: '7 дней' }));
  expect(totals.getByText('12')).toBeTruthy();
  expect(totals.getByText('3')).toBeTruthy();
  expect(totals.getByText(/25\s% от числа просмотров/)).toBeTruthy();
  const other = within(view.getByLabelText('Избранное и обращения'));
  expect(other.getByText('6')).toBeTruthy();
  expect(other.getByText('10')).toBeTruthy();
  expect(other.getByText('22')).toBeTruthy();
  await user.click(view.getByRole('button', { name: 'Просмотры' }));
  expect(
    view.getByRole('button', { name: 'Просмотры', pressed: true }),
  ).toBeTruthy();
  await user.click(view.getByText('Показатели по дням'));
  expect(within(view.getByRole('table')).getAllByRole('row')).toHaveLength(8);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    'v1/analytics/listings/id%2F1',
  );
});

test.each(['close', 'cancel', 'backdrop'])(
  'restores focus and the previous scroll lock on %s',
  async (action) => {
    const user = userEvent.setup();
    request.mockResolvedValue(report);
    document.body.style.overflow = 'auto';
    document.documentElement.style.overflow = 'scroll';
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Статистика' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog');
    const close = screen.getByRole('button', { name: 'Закрыть статистику' });
    expect(document.activeElement).toBe(close);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overflow).toBe('hidden');
    if (action === 'close') await user.click(close);
    if (action === 'cancel') {
      const cancel = new Event('cancel', { cancelable: true });
      fireEvent(dialog, cancel);
      expect(cancel.defaultPrevented).toBe(true);
    }
    if (action === 'backdrop') {
      fireEvent.pointerDown(screen.getByText(title));
      fireEvent.click(dialog);
      expect(screen.getByRole('dialog')).toBe(dialog);
      await user.click(dialog);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe('auto');
    expect(document.documentElement.style.overflow).toBe('scroll');
  },
);

test('keeps failures distinct from empty data and never carries totals over to a different listing', async () => {
  const user = userEvent.setup();
  request
    .mockResolvedValueOnce(report)
    .mockRejectedValueOnce(new ApiError('temporary', 503))
    .mockRejectedValueOnce(new ApiError('forbidden', 403));
  const onClose = vi.fn();
  const view = render(
    <ListingActivityDrawer listingId="first" title={title} onClose={onClose} />,
  );
  await screen.findByText('В избранном сейчас');
  view.rerender(
    <ListingActivityDrawer
      listingId="second"
      title="Студия"
      onClose={onClose}
    />,
  );
  expect(screen.queryByLabelText('Итого за выбранный период')).toBeNull();
  await screen.findByRole('alert');
  await user.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  expect(await screen.findByText(/Статистика доступна автору/)).toBeTruthy();
  expect(screen.queryByLabelText('Итого за выбранный период')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Повторить загрузку' }),
  ).toBeNull();
});
