import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { api, ApiError, ContactPhoneRequiredError } from '../lib/client';
import AccountContactSettings from './account-contact-settings';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});
const base = {
  mode: 'messages',
  phones: [{ id: 'p1', phone: '+79990000001', primary: true, verified: true }],
};
const added = { id: 'p2', phone: '+79990000002', primary: false, verified: false };

test('saves a separate listing contact without an SMS and keeps the verified primary number', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(base)
    .mockResolvedValueOnce({ ...base, phones: [...base.phones, added] })
    .mockResolvedValueOnce(base);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<AccountContactSettings onSessionExpired={vi.fn()} />);
  await screen.findByText(/Основной номер/);
  expect(screen.queryByRole('button', { name: /Удалить/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Дополнительный номер'), {
    target: { value: '8 (999) 000-00-02' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить номер' }),
  );
  const remove = await screen.findByRole('button', {
    name: 'Удалить дополнительный номер ' + added.phone,
  });
  expect(vi.mocked(api).mock.calls[1]).toEqual([
    'v1/account/contact-phones',
    'POST',
    { phone: added.phone },
  ]);
  expect(api).toHaveBeenCalledTimes(2);
  expect(screen.queryByLabelText('Код для дополнительного номера')).toBeNull();
  expect(screen.getAllByText('Подтверждённый номер')).toHaveLength(1);
  expect(remove.closest('li')?.textContent).not.toContain('Подтверждённый номер');
  fireEvent.click(remove);
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /Удалить/ })).toBeNull(),
  );
  expect(vi.mocked(api).mock.calls[2]).toEqual([
    'v1/account/contact-phones/p2',
    'DELETE',
  ]);
  expect(screen.getByText(/Основной номер/)).toBeTruthy();
});

test('shows affected listings after a calls-only conflict and keeps the saved mode until success', async () => {
  const id = '34595315-8b69-4130-afaa-fe6f68672366';
  vi.mocked(api)
    .mockResolvedValueOnce(base)
    .mockRejectedValueOnce(
      new ContactPhoneRequiredError([{ id, title: 'Продажа квартиры' }], 1),
    )
    .mockResolvedValueOnce({ ...base, mode: 'both' });
  render(<AccountContactSettings onSessionExpired={vi.fn()} />);
  const selector = await screen.findByRole<HTMLSelectElement>('combobox', {
    name: 'Способ связи для всех объявлений',
  });
  fireEvent.change(selector, { target: { value: 'calls' } });
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  const link = await screen.findByRole('link', { name: 'Продажа квартиры' });
  expect(link.getAttribute('href')).toBe('/account/listings?listing=' + id);
  expect(selector.value).toBe('calls');
  fireEvent.change(selector, { target: { value: 'both' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }));
  await waitFor(() => expect(selector.value).toBe('both'));
  expect(api).toHaveBeenLastCalledWith('v1/account/contact-settings', 'PATCH', {
    mode: 'both',
  });
});

test('preserves the entered phone and lets the seller retry if saving fails', async () => {
  vi.mocked(api)
    .mockRejectedValueOnce(new Error('Связь прервана'))
    .mockResolvedValueOnce(base)
    .mockRejectedValueOnce(
      new ApiError('Не удалось сохранить номер.', 503),
    )
    .mockResolvedValueOnce({ ...base, phones: [...base.phones, added] });
  render(<AccountContactSettings onSessionExpired={vi.fn()} />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Обновить настройки связи' }),
  );
  fireEvent.change(await screen.findByLabelText('Дополнительный номер'), {
    target: { value: added.phone },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Сохранить номер' }),
  );
  await screen.findByText('Не удалось сохранить номер.');
  expect(screen.getByLabelText<HTMLInputElement>('Дополнительный номер').value).toBe(added.phone);
  expect(screen.queryByLabelText('Код для дополнительного номера')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить номер' }));
  expect(await screen.findByText(added.phone)).toBeTruthy();
});
