import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import Account from './account';

const loadCabinet = vi.hoisted(() => vi.fn());
vi.mock('./account-cabinet', () => {
  loadCabinet();
  return { default: () => <h1>Кабинет</h1> };
});
vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('a guest never loads a private workspace and never sees a working form before the session check', async () => {
  let guest!: () => void;
  vi.mocked(api).mockReturnValueOnce(
    new Promise((_, reject) => {
      guest = () => reject(new ApiError('Гость', 401));
    }),
  );
  render(<Account initialRegister compactEntry />);
  expect(screen.getByRole('status').textContent).toContain('Проверяем аккаунт');
  expect(screen.queryByLabelText('Пароль')).toBeNull();
  expect(loadCabinet).not.toHaveBeenCalled();

  await act(async () => guest());
  expect(screen.getByLabelText('Пароль')).toBeTruthy();
  expect(
    screen
      .getAllByRole('checkbox')
      .filter((box) => box.hasAttribute('required')),
  ).toHaveLength(3);
  expect(loadCabinet).not.toHaveBeenCalled();
});

test('an authenticated visitor loads the workspace without mounting registration', async () => {
  vi.mocked(api).mockResolvedValueOnce({ id: 'buyer', role: 'buyer' });
  const { container } = render(<Account initialRegister compactEntry />);
  const seen = vi.fn();
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.addedNodes) {
        if (
          node instanceof Element &&
          (node.matches('form') || node.querySelector('form'))
        )
          seen();
      }
    }
  });
  observer.observe(container, { subtree: true, childList: true });
  try {
    await screen.findByRole('heading', { name: 'Кабинет' });
    expect(loadCabinet).toHaveBeenCalledTimes(1);
    expect(seen).not.toHaveBeenCalled();
  } finally {
    observer.disconnect();
  }
});
