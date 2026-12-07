import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { afterEach, expect, test, vi } from 'vitest';
import versions from '@raui/config/registration-documents.json';
import { api, ApiError } from '../lib/client';
import AccountDocumentGate from './account-document-gate';
vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));
vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const id = '22222222-2222-4222-8222-222222222222';
const profile = { id, display_name: 'Ирина', documentsAccepted: false };
const renderPage = () =>
  render(
    <AccountDocumentGate>
      <main>Содержимое раздела</main>
    </AccountDocumentGate>,
  );
test.each(['/account/listings', '/admin/support'])(
  'requires conscious acceptance on a direct visit to %s and remembers it on the next visit',
  async (path) => {
    vi.mocked(usePathname).mockReturnValue(path);
    let accepted = false;
    vi.mocked(api).mockImplementation(async (route) => {
      if (route === 'v1/auth/me')
        return { ...profile, documentsAccepted: accepted };
      if (route === 'v1/auth/document-acceptance') {
        accepted = true;
        return { documentsAccepted: true };
      }
      throw new Error(route);
    });
    const page = renderPage();
    expect(screen.queryByText('Содержимое раздела')).toBeNull();
    const box = await screen.findByRole('checkbox');
    expect((box as HTMLInputElement).checked).toBe(false);
    expect(
      screen
        .getByRole('link', { name: 'Пользовательское соглашение' })
        .getAttribute('href'),
    ).toBe('/terms');
    expect(
      screen
        .getByRole('link', { name: 'Политикой конфиденциальности' })
        .getAttribute('href'),
    ).toBe('/privacy');
    expect(
      screen
        .getByRole('link', { name: 'Служба поддержки' })
        .getAttribute('href'),
    ).toBe('/support?write=1');
    const submit = screen.getByRole('button', { name: 'Продолжить' });
    fireEvent.click(submit);
    expect(vi.mocked(api).mock.calls).toEqual([['v1/auth/me']]);
    fireEvent.click(box);
    fireEvent.click(submit);
    await screen.findByText('Содержимое раздела');
    expect(vi.mocked(api).mock.calls).toContainEqual([
      'v1/auth/document-acceptance',
      'POST',
      {
        ...versions,
        expectedUserId: id,
        termsAccepted: true,
        privacyAcknowledged: true,
      },
    ]);
    page.unmount();
    renderPage();
    await screen.findByText('Содержимое раздела');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(
          ([route]) => route === 'v1/auth/document-acceptance',
        ),
    ).toHaveLength(1);
  },
);
test('preserves the current form after sign-in when the new session has already confirmed the documents', async () => {
  vi.mocked(usePathname).mockReturnValue('/account');
  vi.mocked(api)
    .mockRejectedValueOnce(new ApiError('Войдите', 401))
    .mockResolvedValue({ ...profile, documentsAccepted: true });
  render(
    <AccountDocumentGate>
      <input aria-label="Черновик" />
    </AccountDocumentGate>,
  );
  const input = await screen.findByLabelText('Черновик');
  fireEvent.change(input, { target: { value: 'Восстановление доступа' } });
  await act(async () => {
    window.dispatchEvent(
      new CustomEvent('raui-session-changed', {
        detail: { documentsAccepted: true },
      }),
    );
  });
  expect(screen.getByLabelText('Черновик')).toBe(input);
  expect((input as HTMLInputElement).value).toBe('Восстановление доступа');
  expect(vi.mocked(api).mock.calls).toEqual([['v1/auth/me'], ['v1/auth/me']]);
});

test.each([
  '/terms',
  '/privacy',
  '/consent/registration',
  '/consent/newsletter',
  '/support',
  '/account/forgot-password',
  '/account/reset-password',
  '/account/verify-email',
])('keeps %s available without a session check', (path) => {
  vi.mocked(usePathname).mockReturnValue(path);
  renderPage();
  act(() => {
    window.dispatchEvent(new Event('raui-documents-required'));
  });
  expect(screen.getByText('Содержимое раздела')).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
});
test('recovers access after a transient failure without displaying the private page', async () => {
  vi.mocked(usePathname).mockReturnValue('/account/listings');
  vi.mocked(api)
    .mockRejectedValueOnce(new ApiError('Недоступно', 503))
    .mockResolvedValueOnce(profile);
  renderPage();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Повторить проверку' }),
  );
  await screen.findByRole('checkbox');
  expect(screen.queryByText('Содержимое раздела')).toBeNull();
});
test('a protected action on a public page requests acceptance and allows signing out', async () => {
  vi.mocked(usePathname).mockReturnValue('/listings/example');
  vi.mocked(api)
    .mockResolvedValueOnce(profile)
    .mockResolvedValueOnce({})
    .mockRejectedValue(new ApiError('Войдите', 401));
  renderPage();
  expect(api).not.toHaveBeenCalled();
  act(() => {
    window.dispatchEvent(new Event('raui-documents-required'));
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Выйти' }));
  await screen.findByText('Содержимое раздела');
  expect(vi.mocked(api).mock.calls).toContainEqual(['v1/auth/logout', 'POST']);
  expect(
    vi
      .mocked(api)
      .mock.calls.every(([route]) => route !== 'v1/auth/document-acceptance'),
  ).toBe(true);
});
