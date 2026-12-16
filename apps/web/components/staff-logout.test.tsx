import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { feedbackIdentityEvent } from '../lib/feedback-draft';
import { SessionLogout } from './staff-logout';

const message = 'Не удалось выйти. Повторите попытку.';
const draftKey = 'raui_feedback_draft';
const csrfKey = 'raui_csrf';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.removeItem(draftKey);
  sessionStorage.removeItem(csrfKey);
  localStorage.removeItem(feedbackIdentityEvent);
});

function setup(destination: '/admin/login' | '/') {
  const replace = vi.fn();
  const logout = vi.fn<() => Promise<Response>>();
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/auth/csrf')
      return Response.json({ csrfToken: 'test-only' });
    if (path === '/api/v1/auth/logout' && init?.method === 'POST')
      return logout();
    throw new Error('Unexpected request: ' + path);
  });
  // jsdom's Location.replace is non-configurable. Only intercept navigation.
  vi.stubGlobal(
    'window',
    new Proxy(window, {
      get(target, key) {
        return key === 'location'
          ? { replace }
          : Reflect.get(target, key, target);
      },
    }),
  );
  sessionStorage.setItem(draftKey, 'draft');
  sessionStorage.setItem(csrfKey, 'test-only');
  render(<SessionLogout destination={destination} />);
  const button = screen.getByRole('button', { name: 'Выйти' });

  function expectSessionKept() {
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(draftKey)).toBe('draft');
    expect(sessionStorage.getItem(csrfKey)).toBe('test-only');
    expect(localStorage.getItem(feedbackIdentityEvent)).toBeNull();
  }
  async function expectSignedOut() {
    await waitFor(() => expect(replace).toHaveBeenCalledWith(destination));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    expect(sessionStorage.getItem(csrfKey)).toBe('');
    expect(localStorage.getItem(feedbackIdentityEvent)).toBeTruthy();
  }
  return { button, logout, expectSessionKept, expectSignedOut };
}

test('staff logout blocks double clicks, explains 503 and treats 401 on retry as signed out', async () => {
  const { button, logout, expectSessionKept, expectSignedOut } =
    setup('/admin/login');
  let fail!: () => void;
  logout.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(Response.json({}, { status: 503 }));
      }),
  );
  fireEvent.click(button);
  const pending = screen.getByRole('button', { name: 'Выходим…' });
  expect(pending).toBe(button);
  expect(pending).toHaveProperty('disabled', true);
  fireEvent.click(pending);
  await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  expectSessionKept();

  fail();
  const retry = await screen.findByRole('button', {
    name: 'Повторить выход',
    description: message,
  });
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toBe(message);
  expect(alert.id).toBeTruthy();
  expect(retry.getAttribute('aria-describedby')).toBe(alert.id);
  expect(retry).toBe(button);
  expect(retry).toHaveProperty('disabled', false);
  expect(logout).toHaveBeenCalledTimes(1);
  expectSessionKept();

  logout.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  fireEvent.click(retry);
  await expectSignedOut();
  expect(logout).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(message)).toBeNull();
});

test('staff logout with HTTP 201 clears the session and returns to staff sign-in', async () => {
  const { button, logout, expectSignedOut } = setup('/admin/login');
  logout.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
  fireEvent.click(button);
  await expectSignedOut();
  expect(logout).toHaveBeenCalledTimes(1);
});

test('public logout keeps its original label and error and returns to the home page', async () => {
  const { button, logout, expectSessionKept, expectSignedOut } = setup('/');
  logout.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  fireEvent.click(button);
  expect(screen.getByRole('button', { name: 'Выйти' })).toHaveProperty(
    'disabled',
    true,
  );
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(screen.getByRole('button', { name: 'Выйти' })).toHaveProperty(
    'disabled',
    false,
  );
  expectSessionKept();
  logout.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
  fireEvent.click(button);
  await expectSignedOut();
  expect(logout).toHaveBeenCalledTimes(2);
});
