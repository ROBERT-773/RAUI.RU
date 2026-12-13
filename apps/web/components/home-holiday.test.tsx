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

function openAt(date: Date, options?: { reducedMotion?: boolean }) {
  vi.useFakeTimers();
  vi.setSystemTime(date);
  vi.stubGlobal('matchMedia', () => ({
    matches: options?.reducedMotion ?? false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  render(<HomeHoliday initial={{ inSeason: true, seconds: 1 }} />);
  act(() => vi.advanceTimersByTime(0));
}

test('offers free placement and registration, then closes the offer at midnight', () => {
  openAt(new Date(2026, 11, 31, 23, 59, 58));
  const timer = screen.getByRole('timer');
  expect(timer.textContent).toContain('02секунды');
  expect(
    screen.getByRole('heading', { name: 'Разместите объявление бесплатно' }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Разместить объявление' })
      .getAttribute('href'),
  ).toBe('/account?action=publish');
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

test('ends the decoration on January 11 and respects reduced motion', () => {
  openAt(new Date(2027, 0, 10, 23, 59, 59), {
    reducedMotion: true,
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

test('can pause decorative animation without advertising bonuses', () => {
  openAt(new Date(2026, 11, 15, 12));
  expect(
    screen.queryByRole('link', { name: 'Как использовать бонусы' }),
  ).toBeNull();
  const toggle = screen.getByRole('button', { name: 'Анимация' });
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('timer')).toBeTruthy();
});
