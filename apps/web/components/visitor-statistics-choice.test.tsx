import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import VisitorStatisticsChoice from './visitor-statistics-choice';

afterEach(cleanup);
test.each([
  ['Разрешить', 'yes'],
  ['Отказаться', 'no'],
])('Статистика посещений — %s', (name, value) => {
  const choose = vi.fn();
  render(<VisitorStatisticsChoice onChoose={choose} />);
  expect(choose).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: 'Подробнее' }).getAttribute('href'),
  ).toBe('/privacy#statistics');
  fireEvent.click(screen.getByRole('button', { name }));
  expect(choose).toHaveBeenCalledTimes(1);
  expect(choose).toHaveBeenCalledWith(value);
});
