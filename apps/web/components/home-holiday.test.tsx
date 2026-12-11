import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import HomeHoliday from './home-holiday';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function openAt(
  date: Date,
  options?: { reducedMotion?: boolean; bonus?: number | null },
) {
  vi.useFakeTimers();
  vi.setSystemTime(date);
  vi.stubGlobal('matchMedia', () => ({
    matches: options?.reducedMotion ?? false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  render(
    <HomeHoliday
      initial={{ inSeason: true, seconds: 1 }}
      starterBalance={options?.bonus === undefined ? 10000 : options.bonus}
    />,
  );
  act(() => vi.advanceTimersByTime(0));
}

test('shows the confirmed bonus and registration, then closes the offer at midnight', () => {
  openAt(new Date(2026, 11, 31, 23, 59, 58));
  const timer = screen.getByRole('timer');
  expect(timer.textContent).toContain('02секунды');
  expect(
    screen.getByText('10 000', { normalizer: (text) => text }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Зарегистрироваться' })
      .getAttribute('href'),
  ).toBe('/account?action=register');
  act(() => vi.advanceTimersByTime(1000));
  expect(timer.textContent).toContain('01секунды');
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Зарегистрироваться' })).toBeNull();
  expect(
    screen.getByRole('region', { name: 'Новогоднее оформление' }),
  ).toBeTruthy();
});

test('ends the decoration on January 11 and respects reduced motion and unavailable tariffs', () => {
  openAt(new Date(2027, 0, 10, 23, 59, 59), {
    reducedMotion: true,
    bonus: null,
  });
  expect(
    screen.getByRole('region', { name: 'Новогоднее оформление' }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Анимация' })).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  expect(
    screen.queryByRole('region', { name: 'Новогоднее оформление' }),
  ).toBeNull();
});

test('can pause decorative animation and leaves the bonus text hidden if tariffs are unavailable', () => {
  openAt(new Date(2026, 11, 15, 12), { bonus: null });
  expect(
    screen.queryByRole('link', { name: 'Как использовать бонусы' }),
  ).toBeNull();
  const toggle = screen.getByRole('button', { name: 'Анимация' });
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('timer')).toBeTruthy();
});
