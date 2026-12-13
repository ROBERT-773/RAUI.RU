import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import ViewTrend from './listing-view-trend';

afterEach(cleanup);

test('plots a complete window including days with no activity', () => {
  const values = [3, 0, 0, 2, 1, 8, 0, 1, 4, 5, 0, 6, 9, 0];
  const { rerender } = render(<ViewTrend daily={values} compact />);
  const chart = screen.getByRole('img', { name: /Просмотры по дням/ });
  expect(chart.getAttribute('aria-label')).toContain(values.join(', '));
  expect(chart.querySelector('svg')).toBeTruthy();
  rerender(<ViewTrend daily={Array(14).fill(0)} compact={false} />);
  expect(screen.getByText('Просмотры за 14 дней')).toBeTruthy();
});

test('hides an incomplete or invalid series instead of inventing points', () => {
  const { rerender } = render(<ViewTrend daily={[8, 2]} compact />);
  expect(screen.queryByRole('img')).toBeNull();
  rerender(<ViewTrend daily={[...Array(13).fill(4), -1]} compact />);
  expect(screen.queryByRole('img')).toBeNull();
});
