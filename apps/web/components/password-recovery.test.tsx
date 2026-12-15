import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import PasswordRecovery from './password-recovery';
import { StrictMode } from 'react';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
});

test('A browser storage write failure cannot turn a successful reset into an error', async () => {
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=' + 'c'.repeat(43),
  );
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage unavailable', 'QuotaExceededError');
  });
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    json: async () => ({ ok: true }),
  }));
  render(<PasswordRecovery confirm />);
  for (const label of ['Новый пароль', 'Повторите пароль'])
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: 'x'.repeat(8) },
    });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить пароль' }));
  await screen.findByText('Пароль изменён. Войдите с новым паролем.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
});

test('Requests recovery without revealing whether an account exists or allowing duplicate submission', async () => {
  let finish: (() => void) | undefined;
  const requests: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push([url, JSON.parse(init.body as string)]);
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return { ok: true, json: async () => ({ accepted: true }) };
  });
  render(<PasswordRecovery />);
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'person@example.test' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ссылку' }));
  fireEvent.submit(screen.getByLabelText('Email').closest('form')!);
  expect(
    (screen.getByRole('button', { name: 'Отправляем…' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  finish!();
  await screen.findByText(
    'Если аккаунт с этим email существует, мы отправим ссылку для восстановления. Ссылка действует 15 минут.',
  );
  expect(requests).toEqual([
    ['/api/v1/auth/password-reset', { email: 'person@example.test' }],
  ]);
});

test('Consumes a fragment token, checks password confirmation and returns to login after reset', async () => {
  const token = 'a'.repeat(43);
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=' + token,
  );
  const requests: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push([url, JSON.parse(init.body as string)]);
    return { ok: true, json: async () => ({ ok: true }) };
  });
  render(
    <StrictMode>
      <PasswordRecovery confirm />
    </StrictMode>,
  );
  expect(window.location.hash).toBe('');
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить пароль',
  });
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Новый пароль'), {
    target: { value: 'x'.repeat(8) },
  });
  fireEvent.change(screen.getByLabelText('Повторите пароль'), {
    target: { value: 'different-password' },
  });
  expect(save.disabled).toBe(true);
  expect(
    screen.getByText('Пароли пока не совпадают').closest('li'),
  ).toBeTruthy();
  expect(requests).toEqual([]);
  fireEvent.change(screen.getByLabelText('Повторите пароль'), {
    target: { value: 'x'.repeat(8) },
  });
  expect(save.disabled).toBe(false);
  expect(screen.getByText('Пароли совпадают').closest('li')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить пароль' }));
  await screen.findByText('Пароль изменён. Войдите с новым паролем.');
  expect(
    screen.getByRole('link', { name: 'Войти в аккаунт' }).getAttribute('href'),
  ).toBe('/account');
  expect(requests).toEqual([
    ['/api/v1/auth/password-reset/confirm', { token, password: 'x'.repeat(8) }],
  ]);
});

test('Reveals each new password independently without submitting or changing the value', () => {
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=' + 'a'.repeat(43),
  );
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<PasswordRecovery confirm />);
  const password = screen.getByLabelText<HTMLInputElement>('Новый пароль');
  const repeat = screen.getByLabelText<HTMLInputElement>('Повторите пароль');
  const show = screen.getByRole('button', { name: 'Показать новый пароль' });
  const showRepeat = screen.getByRole('button', {
    name: 'Показать повтор пароля',
  });
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить пароль',
  });
  expect([password.type, repeat.type]).toEqual(['password', 'password']);
  expect(show.getAttribute('aria-controls')).toBe(password.id);
  expect(showRepeat.getAttribute('aria-controls')).toBe(repeat.id);
  fireEvent.change(password, { target: { value: 'x'.repeat(128) } });
  fireEvent.change(repeat, { target: { value: 'x'.repeat(127) } });
  fireEvent.click(show);
  expect([password.type, repeat.type]).toEqual(['text', 'password']);
  expect(save.disabled).toBe(true);
  fireEvent.click(showRepeat);
  expect([password.type, repeat.type]).toEqual(['text', 'text']);
  fireEvent.change(repeat, { target: { value: 'x'.repeat(128) } });
  fireEvent.click(screen.getByRole('button', { name: 'Скрыть новый пароль' }));
  expect([password.type, repeat.type]).toEqual(['password', 'text']);
  fireEvent.click(screen.getByRole('button', { name: 'Скрыть повтор пароля' }));
  for (const field of [password, repeat]) {
    expect(field.type).toBe('password');
    expect(field.autocomplete).toBe('new-password');
    expect(field.value).toBe('x'.repeat(128));
  }
  expect(save.disabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

test('Hides revealed passwords when leaving the page or switching tabs', () => {
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=' + 'a'.repeat(43),
  );
  render(<PasswordRecovery confirm />);
  for (const event of ['pagehide', 'visibilitychange']) {
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать новый пароль' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Показать повтор пароля' }),
    );
    if (event === 'pagehide') fireEvent(window, new Event(event));
    else {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      fireEvent(document, new Event(event));
    }
    for (const label of ['Новый пароль', 'Повторите пароль'])
      expect(screen.getByLabelText<HTMLInputElement>(label).type).toBe(
        'password',
      );
  }
});

test('opens a replacement recovery link in the same tab and clears the old form', async () => {
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=invalid',
  );
  render(<PasswordRecovery confirm />);
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
  window.location.hash = 'token=' + 'e'.repeat(43);
  const password =
    await screen.findByLabelText<HTMLInputElement>('Новый пароль');
  expect(window.location.hash).toBe('');
  fireEvent.change(password, { target: { value: 'unfinished-password' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Показать новый пароль' }),
  );
  window.location.hash = 'token=' + 'f'.repeat(43);
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>('Новый пароль').value).toBe(
      '',
    ),
  );
  expect(screen.getByLabelText<HTMLInputElement>('Новый пароль').type).toBe(
    'password',
  );
  expect(window.location.hash).toBe('');
});

test('A staff password warning clears on edit and the same link supports a corrected retry', async () => {
  const token = 's'.repeat(43);
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=' + token,
  );
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 422 }))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal('fetch', fetch);
  render(<PasswordRecovery confirm />);
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить пароль',
  });
  const first = screen.getByLabelText<HTMLInputElement>('Новый пароль');
  const second = screen.getByLabelText<HTMLInputElement>('Повторите пароль');
  for (const field of [first, second])
    fireEvent.change(field, { target: { value: 'x'.repeat(8) } });
  fireEvent.click(save);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'от 12 символов',
  );
  expect(first.minLength).toBe(12);
  expect(second.minLength).toBe(12);
  expect(save.disabled).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Показать новый пароль' }),
  );
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.change(first, { target: { value: 'x'.repeat(12) } });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(save.disabled).toBe(true);
  fireEvent.change(second, { target: { value: 'x'.repeat(12) } });
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  await screen.findByText('Пароль изменён. Войдите с новым паролем.');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetch.mock.calls[1]?.[1].body ?? '{}')).toEqual({
    token,
    password: 'x'.repeat(12),
  });
});

test('Rejects a missing token without showing a password form', () => {
  render(<PasswordRecovery confirm />);
  expect(screen.getByRole('alert').textContent).toContain(
    'Ссылка недействительна',
  );
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
});

test('Rejects malformed fragment tokens', () => {
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=invalid',
  );
  render(<PasswordRecovery confirm />);
  expect(screen.getByRole('alert').textContent).toContain(
    'Ссылка недействительна',
  );
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
  expect(window.location.hash).toBe('');
});

for (const length of [7, 129])
  test(`Rejects a password of ${length} characters before calling the API`, () => {
    window.history.replaceState(
      null,
      '',
      '/account/reset-password#token=' + 'd'.repeat(43),
    );
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<PasswordRecovery confirm />);
    for (const label of ['Новый пароль', 'Повторите пароль'])
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: 'x'.repeat(length) },
      });
    fireEvent.submit(screen.getByLabelText('Новый пароль').closest('form')!);
    expect(screen.getByRole('alert').textContent).toContain('от 8 до 128');
    expect(fetch).not.toHaveBeenCalled();
  });

test('A request failure offers retry without claiming email delivery', async () => {
  vi.stubGlobal('fetch', async () => ({ ok: false, status: 503 }));
  render(<PasswordRecovery />);
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'person@example.test' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ссылку' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Попробуйте позже',
  );
  expect(
    (
      screen.getByRole('button', {
        name: 'Отправить ссылку',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});

test('Shows an actionable invalid or expired link error without exposing response details', async () => {
  window.history.replaceState(
    null,
    '',
    '/account/reset-password#token=' + 'b'.repeat(43),
  );
  vi.stubGlobal('fetch', async () => ({ ok: false, status: 400 }));
  render(<PasswordRecovery confirm />);
  for (const label of ['Новый пароль', 'Повторите пароль'])
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: 'x'.repeat(8) },
    });
  fireEvent.click(
    screen.getByRole('button', { name: 'Показать новый пароль' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Показать повтор пароля' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить пароль' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Запросите новую ссылку',
  );
  for (const label of ['Новый пароль', 'Повторите пароль']) {
    const field = screen.getByLabelText<HTMLInputElement>(label);
    expect(field.type).toBe('password');
    expect(field.value).toBe('x'.repeat(8));
  }
});
