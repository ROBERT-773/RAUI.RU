import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import { AccountEntryGate } from './account-document-gate';
import AccountPageEntry from './account-page-entry';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function entry(previewRegistration: boolean) {
  return (
    <AccountEntryGate previewRegistration={previewRegistration}>
      <AccountPageEntry initialRegister inlineDialog={previewRegistration} />
    </AccountEntryGate>
  );
}

test.each([503, 429])(
  'keeps the login identifier and offers retry on a %s focus check after switching from signup',
  async (status) => {
    let probes = 0;
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === 'v1/auth/social/capabilities') return { providers: [] };
      if (path === 'v1/auth/me' && ++probes === 2)
        throw new ApiError('Временно недоступно', status);
      throw new ApiError('Гость', 401);
    });
    render(entry(true));
    const login = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Вход',
    });
    await waitFor(() => expect(login.disabled).toBe(false));
    fireEvent.click(login);
    const field = screen.getByLabelText<HTMLInputElement>(
      'Email, ID или телефон',
    );
    fireEvent.change(field, { target: { value: 'user@example.test' } });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(field.closest('[inert]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить проверку' }));
    await waitFor(() => expect(field.closest('[inert]')).toBeNull());
    expect(screen.getByLabelText('Email, ID или телефон')).toBe(field);
    expect(field.value).toBe('user@example.test');
    expect(probes).toBe(3);
  },
);

test('only the direct guest document includes initial editable signup controls with native submission disabled', () => {
  const guest = new DOMParser().parseFromString(
    renderToString(entry(true)),
    'text/html',
  );
  expect(guest.querySelector('dialog[open] form[method=dialog]')).toBeTruthy();
  expect(guest.querySelector('input[type=password]:enabled')).toBeTruthy();
  expect(
    guest.querySelectorAll('input[type=checkbox][required]:enabled'),
  ).toHaveLength(3);
  expect(guest.querySelector('button[type=submit]:disabled')).toBeTruthy();
  const guarded = renderToString(entry(false));
  expect(guarded).not.toContain('name="password"');
  expect(guarded).toContain('Проверяем доступ');
  expect(api).not.toHaveBeenCalled();
});

test('rehydrates previously filled controls, blocks submission until a guest verdict and preserves input on retry', async () => {
  let fail!: () => void;
  const pending = new Promise((_, reject) => {
    fail = () => reject(new ApiError('Сеть', 503));
  });
  const routes: string[] = [];
  vi.mocked(api).mockImplementation(async (path) => {
    routes.push(path);
    if (path === 'v1/auth/social/capabilities') return { providers: [] };
    if (
      path === 'v1/auth/me' &&
      routes.filter((route) => route === path).length === 1
    )
      return pending;
    throw new ApiError('Гость', 401);
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  container.innerHTML = renderToString(entry(true));
  const form = container.querySelector('form')!;
  const name = form.querySelector<HTMLInputElement>('input[name=name]')!;
  name.value = 'Анна';
  form.querySelector<HTMLSelectElement>('select[name=role]')!.value = 'buyer';
  form.querySelector<HTMLInputElement>('input[name=email]')!.value =
    'test@example.test';
  form.querySelector<HTMLInputElement>('input[name=password]')!.value =
    'prehydration-test';
  const checks = Array.from(
    form.querySelectorAll<HTMLInputElement>('input[type=checkbox][required]'),
  );
  checks.forEach((input) => {
    input.checked = true;
  });
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  render(entry(true), { container, hydrate: true });
  expect(submit.disabled).toBe(true);
  fireEvent.submit(form);
  expect(routes).not.toContain('v1/auth/register');
  await act(async () => fail());
  expect(submit.disabled).toBe(true);
  const retry = screen.getByRole('button', { name: 'Повторить проверку' });
  expect(
    retry.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(retry);
  await waitFor(() => expect(submit.disabled).toBe(false));
  expect(screen.getByLabelText('Имя')).toBe(name);
  expect(name.value).toBe('Анна');
  expect(checks.every((input) => input.checked)).toBe(true);
  expect(routes.filter((path) => path === 'v1/auth/me')).toHaveLength(2);
  for (const input of checks) {
    fireEvent.click(input);
    expect(submit.disabled).toBe(true);
    fireEvent.click(input);
    expect(submit.disabled).toBe(false);
  }
});

test('a session that appears during hydration must accept the current documents before opening a workspace', async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path === 'v1/auth/me'
      ? { id: 'existing', display_name: 'Ольга', documentsAccepted: false }
      : { providers: [] },
  );
  render(entry(true));
  await screen.findByRole('heading', { name: 'Документы аккаунта' });
  expect(screen.queryByLabelText('Пароль')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Зарегистрироваться' }),
  ).toBeNull();
});
