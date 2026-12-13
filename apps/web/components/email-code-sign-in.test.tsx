import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import EmailCodeSignIn from './email-code-sign-in';
import {
  checkRequiredSignupDocuments,
  openAdditionalSignupConsents,
} from './registration-documents.test-helpers';
import { recordStatisticsGoal } from '../lib/metrika';
vi.mock('../lib/metrika', () => ({ recordStatisticsGoal: vi.fn() }));

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const path = 'v1/auth/email-sign-in';
const challenge = {
  challengeId: 'email-test',
  expiresAt: new Date(Date.now() + 300000).toISOString(),
  resendAfter: new Date(Date.now() + 60000).toISOString(),
};
const session = { user: { role: 'buyer' }, csrfToken: 'test-session' };
test('signs an existing account in by email code without asking for a role or password', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(challenge)
    .mockResolvedValueOnce(session);
  const done = vi.fn();
  render(<EmailCodeSignIn onSession={done} onOther={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'guest@example.test' },
  });
  expect(screen.queryByRole('combobox', { name: 'Кто вы?' })).toBeNull();
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  await screen.findByRole('dialog', { name: 'Подтверждение почты' });
  const proof = {
    email: 'guest@example.test',
    browserKey: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
  };
  expect(api).toHaveBeenCalledWith(path, 'POST', proof, {
    idempotencyKey: expect.any(String),
  });
  expect(screen.queryByLabelText('Пароль')).toBeNull();
  await act(async () =>
    fireEvent.change(screen.getByLabelText('Код подтверждения'), {
      target: { value: '000234' },
    }),
  );
  expect(api).toHaveBeenLastCalledWith(path + '/confirm', 'POST', {
    ...proof,
    challengeId: 'email-test',
    code: '000234',
  });
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith('login_success');
  expect(done).toHaveBeenCalledExactlyOnceWith(session);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('combobox', { name: 'Кто вы?' })).toBeNull();
});

test('a proven new email requires an explicit agent role and preserves the same proof across a retry', async () => {
  const done = vi.fn();
  const agent = { ...session, user: { role: 'agent' } };
  vi.mocked(api)
    .mockResolvedValueOnce(challenge)
    .mockRejectedValueOnce(new ApiError('acceptance required', 428))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(agent);
  render(<EmailCodeSignIn onSession={done} onOther={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'new@example.test' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  fireEvent.change(await screen.findByLabelText('Код подтверждения'), {
    target: { value: '012345' },
  });
  const checkbox = await screen.findByRole<HTMLInputElement>('checkbox', {
    name: /Я принимаю Пользовательское соглашение/,
  });
  const role = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Кто вы?',
  });
  expect(role.required).toBe(true);
  expect(role.value).toBe('');
  expect(document.activeElement).toBe(role);
  expect(checkbox.checked).toBe(false);
  openAdditionalSignupConsents();
  const newsletter = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /Согласен получать от ООО/,
  });
  expect(newsletter.checked).toBe(false);
  const processing = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /согласие на обработку персональных данных при регистрации/i,
  });
  expect(processing.checked).toBe(false);
  fireEvent.click(processing);
  expect(newsletter.checked).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Создать аккаунт' }));
  expect(api).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Имя'), {
    target: { value: 'Анна' },
  });
  checkRequiredSignupDocuments();
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Создать аккаунт',
  });
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(api).toHaveBeenCalledTimes(2);
  fireEvent.change(role, { target: { value: 'agent' } });
  expect(submit.disabled).toBe(false);
  await act(async () => fireEvent.click(submit));
  expect((await screen.findByRole('alert')).textContent).toMatch(
    /Не удалось связаться/,
  );
  expect(role.value).toBe('agent');
  expect(done).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(submit));
  expect(api).toHaveBeenLastCalledWith(
    path + '/confirm',
    'POST',
    expect.objectContaining({
      code: '012345',
      challengeId: challenge.challengeId,
      displayName: 'Анна',
      registrationRole: 'agent',
      acceptance: {
        termsAccepted: true,
        privacyAcknowledged: true,
        termsVersion: '2026-11-29',
        privacyVersion: '2026-11-29',
        listingRulesAccepted: true,
        listingRulesVersion: '2026-12-13',
        processingConsentVersion: '2026-12-08',
      },
    }),
  );
  expect(vi.mocked(api).mock.calls[3]).toEqual(vi.mocked(api).mock.calls[2]);
  expect(done).toHaveBeenCalledExactlyOnceWith({
    ...agent,
    newlyRegistered: true,
  });
  expect(recordStatisticsGoal).toHaveBeenCalledExactlyOnceWith(
    'registration_success',
  );
});

test('keeps alternative sign-in available after a temporary delivery failure', async () => {
  vi.mocked(api).mockRejectedValueOnce(new ApiError('unavailable', 503));
  const other = vi.fn();
  render(<EmailCodeSignIn onSession={vi.fn()} onOther={other} />);
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'guest@example.test' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(
    /не удалось отправить код/i,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Другой способ' }));
  expect(other).toHaveBeenCalledOnce();
});

test('recovery requests an existing account and never offers a registration role', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(challenge)
    .mockResolvedValueOnce(session);
  const done = vi.fn();
  render(<EmailCodeSignIn recoveryMode onSession={done} onOther={vi.fn()} />);
  expect(
    screen.getByRole('heading', { name: 'Восстановить доступ' }),
  ).toBeTruthy();
  expect(screen.queryByRole('combobox', { name: 'Кто вы?' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'known@example.test' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Получить код' }));
  const field = await screen.findByLabelText('Код подтверждения');
  await act(async () =>
    fireEvent.change(field, { target: { value: '000234' } }),
  );
  expect(api).toHaveBeenLastCalledWith(
    path + '/confirm',
    'POST',
    expect.objectContaining({ existingOnly: true, code: '000234' }),
  );
  expect(done).toHaveBeenCalledOnce();
});

test('a rate-limited first request waits until the server deadline only for the matching address', async () => {
  vi.useFakeTimers();
  try {
    const start = Date.parse('2026-01-02T09:00:00Z');
    vi.setSystemTime(start);
    vi.mocked(api)
      .mockRejectedValueOnce(new ApiError('limited', 429, 3600))
      .mockResolvedValueOnce(challenge);
    render(<EmailCodeSignIn onSession={vi.fn()} onOther={vi.fn()} />);
    const field = screen.getByLabelText('Email') as HTMLInputElement;
    const send = screen.getByRole('button', {
      name: 'Получить код',
    }) as HTMLButtonElement;
    fireEvent.change(field, { target: { value: 'guest@example.test' } });
    await act(async () => fireEvent.click(send));
    expect(send.disabled).toBe(true);
    expect(screen.getByRole('status').querySelector('time')?.dateTime).toBe(
      new Date(start + 3600000).toISOString(),
    );
    expect(field.disabled).toBe(false);
    expect(
      (
        screen.getByRole('button', {
          name: 'Другой способ',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    fireEvent.submit(field.closest('form')!);
    expect(api).toHaveBeenCalledTimes(1);
    fireEvent.change(field, { target: { value: 'other@example.test' } });
    expect(send.disabled).toBe(false);
    fireEvent.change(field, { target: { value: 'GUEST@example.test' } });
    expect(send.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTime(3600000));
    expect(send.disabled).toBe(false);
    await act(async () => fireEvent.click(send));
    expect(api).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test.each(['first', 'resend'])(
  'a definite outage creates a fresh key on the next %s send, but a lost response reuses it',
  async (step) => {
    const ready = {
      ...challenge,
      resendAfter: new Date(Date.now() - 10000).toISOString(),
    };
    if (step === 'resend') vi.mocked(api).mockResolvedValueOnce(ready);
    vi.mocked(api)
      .mockRejectedValueOnce(new ApiError('unavailable', 503))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce({ ...challenge, challengeId: 'replacement' });
    render(<EmailCodeSignIn onSession={vi.fn()} onOther={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'guest@example.test' },
    });
    const click = async (name: string) =>
      act(async () => fireEvent.click(screen.getByRole('button', { name })));
    if (step === 'resend') await click('Получить код');
    const send = step === 'resend' ? 'Отправить новый код' : 'Получить код';
    await click(send);
    await click(send);
    await click(step === 'resend' ? 'Проверить отправку' : send);
    const keys = vi
      .mocked(api)
      .mock.calls.slice(-3)
      .map((call) => call[3]?.idempotencyKey);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
    expect(keys[2]).toBe(keys[1]);
  },
);

test('on return from the mailbox an expired code is never submitted and a new one can be requested', async () => {
  vi.useFakeTimers();
  try {
    const start = Date.parse('2026-01-02T09:00:00Z');
    vi.setSystemTime(start);
    vi.mocked(api).mockResolvedValueOnce({
      ...challenge,
      expiresAt: new Date(start + 3600000).toISOString(),
      resendAfter: new Date(start + 60000).toISOString(),
    });
    render(<EmailCodeSignIn onOther={vi.fn()} onSession={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'guest@example.test' },
    });
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Получить код' })),
    );
    expect(screen.getByText(/Код действует до/)).toBeTruthy();
    vi.setSystemTime(start + 3600001);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText(/Срок действия кода истёк/)).toBeTruthy();
    const field = screen.getByLabelText(
      'Код подтверждения',
    ) as HTMLInputElement;
    expect(field.readOnly).toBe(true);
    fireEvent.change(field, { target: { value: '000234' } });
    expect(api).toHaveBeenCalledTimes(1);
    expect(
      (
        screen.getByRole('button', {
          name: 'Отправить новый код',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
