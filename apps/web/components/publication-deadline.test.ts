import { expect, test } from 'vitest';
import {
  publicationDeadline,
  remainingPublicationDays,
} from './publication-deadline';

const day = 86_400_000;

test('publication expires at the same instant after thirty 24-hour periods', () => {
  const start = '2026-10-01T21:15:00-04:00';
  expect(publicationDeadline(start)).toBe(Date.parse(start) + 30 * day);
});

test.each([
  [29 * day, '29 дней до снятия'],
  [21 * day, '21 день до снятия'],
  [12 * day, '12 дней до снятия'],
  [day + 1, '2 дня до снятия'],
  [1, '1 день до снятия'],
  [0, 'Срок публикации истёк'],
])('renders the remaining %i milliseconds', (left, expected) => {
  expect(remainingPublicationDays(Number(left), 0)).toBe(expected);
});
