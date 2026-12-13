import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import OrganizationEmailAcceptance from './organization-email-acceptance';
import { checkRequiredSignupDocuments } from './registration-documents.test-helpers';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
vi.mock('./account', () => ({
  default: () => <button>Зарегистрироваться</button>,
}));

const token = 'i'.repeat(43);
const capabilities = {
  smsAvailable: true,
  emailAvailable: true,
  resetLinkAvailable: true,
};

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
  vi.resetAllMocks();
});

test('agency sign-up appears only after server validation of the fragment token', async () => {
  history.replaceState(null, '', '/account/accept-invitation#token=' + token);
  let release!: () => void;
  vi.mocked(api).mockReturnValue(
    new Promise((resolve) => {
      release = () => resolve({ valid: true });
    }),
  );
  render(<OrganizationEmailAcceptance {...capabilities} />);
  expect(
    screen.queryByRole('button', { name: 'Зарегистрироваться' }),
  ).toBeNull();
  expect(api).toHaveBeenCalledWith(
    'v1/auth/organization-email-invitations/validate',
    'POST',
    { token },
  );
  release();
  expect(
    await screen.findByRole('button', { name: 'Зарегистрироваться' }),
  ).toBeTruthy();
});

test('an expired or used invitation does not expose the sign-up form', async () => {
  history.replaceState(null, '', '/account/accept-invitation#token=' + token);
  vi.mocked(api).mockResolvedValue({ valid: false });
  render(<OrganizationEmailAcceptance {...capabilities} />);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Ссылка недоступна',
  );
  expect(
    screen.queryByRole('button', { name: 'Зарегистрироваться' }),
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Создать аккаунт по приглашению' }),
  ).toBeNull();
});

test('invite registration uses the emailed token and displays restricted onboarding', async () => {
  history.replaceState(null, '', '/account/accept-invitation#token=' + token);
  vi.mocked(api)
    .mockResolvedValueOnce({ valid: true })
    .mockResolvedValueOnce({
      user: { id: 'employee', email_verified_at: 'today' },
      csrfToken: 'csrf',
    })
    .mockResolvedValueOnce({
      organizationName: 'Агентство Север',
      role: 'member',
      needsPhone: true,
      canAccept: true,
      accepted: false,
    })
    .mockResolvedValueOnce({ numericOtp: { available: false } });
  render(<OrganizationEmailAcceptance {...capabilities} />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Создать аккаунт по приглашению',
    }),
  );
  expect(screen.queryByLabelText('Email')).toBeNull();
  expect(screen.queryByLabelText('Роль')).toBeNull();
  fireEvent.change(screen.getByLabelText('Имя'), { target: { value: 'Анна' } });
  fireEvent.change(screen.getByLabelText('Новый пароль'), {
    target: { value: 'long-fixture-password' },
  });
  fireEvent.change(screen.getByLabelText('Повторите пароль'), {
    target: { value: 'long-fixture-password' },
  });
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить пароль' })
      .disabled,
  ).toBe(true);
  checkRequiredSignupDocuments();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить пароль' }));
  expect(
    await screen.findByText(/Ожидает подтверждения телефона/),
  ).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Открыть кабинет' })).toBeNull();
  expect(api).toHaveBeenCalledWith(
    'v1/auth/organization-email-invitations/register',
    'POST',
    {
      token,
      displayName: 'Анна',
      password: 'long-fixture-password',
      acceptance: expect.objectContaining({
        termsAccepted: true,
        privacyAcknowledged: true,
        listingRulesAccepted: true,
        listingRulesVersion: '2026-12-13',
      }),
    },
  );
});
