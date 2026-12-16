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

test.each([
  [1, '1 день, 1 час, 1 минута, 1 секунда'],
  [2, '2 дня, 2 часа, 2 минуты, 2 секунды'],
  [5, '5 дней, 5 часов, 5 минут, 5 секунд'],
  [11, '11 дней, 11 часов, 11 минут, 11 секунд'],
  [15, '15 дней, 15 часов, 15 минут, 15 секунд'],
  [21, '21 день, 21 час, 21 минута, 21 секунда'],
] as const)('uses Russian countdown units for %i', (value, spoken) => {
  const remaining = value * (86400 + 3600 + 60 + 1);
  openAt(new Date(new Date(2027, 0, 1).getTime() - remaining * 1000));
  const timer = screen.getByRole('timer', {
    name: `До Нового года осталось ${spoken}`,
  });
  expect(
    Array.from(timer.querySelectorAll('small'), (unit) => unit.textContent),
  ).toEqual(['дн.', 'ч', 'мин', 'с']);
});

test('rolls over from a full day to the last 23 hours', () => {
  openAt(new Date(2026, 11, 31));
  const timer = screen.getByRole('timer', {
    name: 'До Нового года осталось 1 день, 0 часов, 0 минут, 0 секунд',
  });
  act(() => vi.advanceTimersByTime(1000));
  expect(timer.getAttribute('aria-label')).toBe(
    'До Нового года осталось 0 дней, 23 часа, 59 минут, 59 секунд',
  );
});

test('offers free placement and registration, then closes the offer at midnight', () => {
  openAt(new Date(2026, 11, 31, 23, 59, 58));
  const timer = screen.getByRole('timer');
  expect(timer.textContent).toContain('02с');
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
  expect(timer.textContent).toContain('01с');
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
