import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../lib/client';
import RegistrationFields from './registration-fields';
import { requiredSignupCheckboxes } from './registration-documents.test-helpers';
import SocialSignInOptions, {
  SocialProfilePreview,
  linkSocialProfile,
  useSocialProfile,
} from './social-sign-in-options';

afterEach(cleanup);
vi.mock('../lib/client', () => ({ api: vi.fn() }));
beforeEach(() => vi.mocked(api).mockReset());

it('keeps all four providers legible and gives honest feedback while a provider is unavailable', async () => {
  vi.mocked(api).mockResolvedValue({ providers: [] });
  const user = userEvent.setup();
  render(<SocialSignInOptions />);

  const options = within(
    screen.getByRole('region', { name: 'Вход через соцсети' }),
  );
  for (const name of ['ВКонтакте', 'Telegram', 'Google', 'MAX']) {
    const option = options.getByRole('button', { name: `Войти через ${name}` });
    expect(
      document.getElementById(option.getAttribute('aria-describedby')!)
        ?.textContent,
    ).toBe('Скоро');
    await user.click(option);
    expect(options.getByRole('status').textContent).toBe(
      `Вход через ${name} скоро будет доступен`,
    );
  }
  expect(options.queryByRole('link')).toBeNull();
});

it('offers native OAuth navigation for configured providers and keeps MAX honest', async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockResolvedValue({
    providers: ['vk', 'telegram', 'google', 'max', 'other'],
  });
  const { rerender } = render(<SocialSignInOptions />);

  for (const [provider, label] of [
    ['vk', 'ВКонтакте'],
    ['telegram', 'Telegram'],
    ['google', 'Google'],
  ]) {
    const link = await screen.findByRole('link', {
      name: `Войти через ${label}`,
    });
    expect(link.getAttribute('href')).toBe(`/account/social/${provider}/start`);
  }
  await user.click(screen.getByRole('button', { name: 'Войти через MAX' }));
  expect(screen.getByRole('status').textContent).toBe(
    'Вход через MAX скоро будет доступен',
  );

  rerender(<SocialSignInOptions busy />);
  expect(screen.queryByRole('link')).toBeNull();
  expect(
    screen
      .getAllByRole<HTMLButtonElement>('button')
      .every(({ disabled }) => disabled),
  ).toBe(true);
});

it('links the verified profile only through the authenticated action', async () => {
  vi.mocked(api).mockResolvedValue({ provider: 'google' });
  await expect(linkSocialProfile('expected-user')).resolves.toEqual({
    provider: 'google',
  });
  expect(api).toHaveBeenCalledWith(
    'v1/auth/social/profile/link',
    'POST',
    { expectedUserId: 'expected-user' },
    { requireSession: true },
  );
});

it('drops cached verified profile data when the active account changes', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce({
      profile: {
        provider: 'google',
        givenName: 'Мария',
        familyName: null,
        displayName: 'Мария',
        avatarPath: null,
        linked: true,
      },
    })
    .mockResolvedValueOnce({ profile: null });
  const { result, rerender } = renderHook(
    ({ viewerId }) => useSocialProfile(true, viewerId),
    { initialProps: { viewerId: 'original-user' } },
  );
  await waitFor(() => expect(result.current?.givenName).toBe('Мария'));
  rerender({ viewerId: 'different-user' });
  expect(result.current).toBeNull();
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
});

it('social registration keeps consent and contact required while omitting a redundant password', () => {
  render(
    <RegistrationFields
      busy={false}
      fieldsReady={false}
      documentsReady={false}
      email="contact@example.test"
      initialName="Мария"
      initialFamilyName="Тестовая"
      mode="social"
      onDocumentsReady={vi.fn()}
    />,
  );
  const email = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Email',
  });
  expect(email.value).toBe('contact@example.test');
  expect(email.required).toBe(true);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Имя' }).value,
  ).toBe('Мария');
  expect(
    requiredSignupCheckboxes().every(
      (checkbox) => checkbox.required && !checkbox.checked,
    ),
  ).toBe(true);
  expect(screen.queryByLabelText('Пароль')).toBeNull();
});

it('previews the verified name and portal-served avatar and keeps the name if the avatar is unavailable', () => {
  const { container } = render(
    <SocialProfilePreview
      profile={{
        provider: 'telegram',
        givenName: 'Мария',
        familyName: 'Тестовая',
        displayName: null,
        avatarPath: '/api/v1/auth/social/profile-avatar',
        linked: false,
        suggestedEmail: null,
      }}
    />,
  );
  const image = container.querySelector('img')!;
  expect(image.src).toBe(
    new URL('/api/v1/auth/social/profile-avatar', window.location.href).href,
  );
  expect(screen.getByText('Мария Тестовая')).toBeTruthy();
  fireEvent.error(image);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('Мария Тестовая')).toBeTruthy();
});
