import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import ProfessionalReviewQueue from './professional-review-queue';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
const path = 'v1/admin/professional-reviews';
const review = {
  id: 'review-1',
  profileId: 'profile-8',
  profileName: 'Ирина Л.',
  authorName: 'Олег',
  text: 'Помогла проверить документы.',
  rating: 5,
  createdAt: '2026-11-25T21:04:00Z',
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('the moderator can page through pending reviews, publish and reject the intended review', async () => {
  const second = {
    ...review,
    id: 'review-2',
    profileId: 'profile-2',
    profileName: 'Бюро',
  };
  const rows = [review, second];
  vi.mocked(api).mockImplementation(async (url, method, body) => {
    if (method === 'POST') {
      const id = url.split('/').at(-2);
      const index = rows.findIndex((item) => item.id === id);
      expect(index).toBeGreaterThanOrEqual(0);
      rows.splice(index, 1);
      return {
        id,
        state:
          (body as { decision: string }).decision === 'approve'
            ? 'approved'
            : 'rejected',
      };
    }
    const page = url.endsWith('page=2') ? 2 : 1;
    return {
      items: rows.slice(page - 1, page),
      hasMore: rows.length > page,
      page,
    };
  });
  render(<ProfessionalReviewQueue />);
  const first = within(
    await screen.findByRole('article', { name: review.profileName }),
  );
  expect(first.getByText('Оценка: 5 из 5')).toBeTruthy();
  expect(first.getByText(review.text)).toBeTruthy();
  expect(first.getByRole('link').getAttribute('href')).toBe(
    '/professionals/' + review.profileId,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }));
  const next = within(
    await screen.findByRole('article', { name: second.profileName }),
  );
  fireEvent.click(next.getByRole('button', { name: 'Отклонить отзыв' }));
  await screen.findByText('Отзыв отклонён.');
  const remaining = within(
    await screen.findByRole('article', { name: review.profileName }),
  );
  fireEvent.click(
    remaining.getByRole('button', { name: 'Опубликовать отзыв' }),
  );
  await screen.findByText('Отзывов на проверке нет.');
  expect(screen.getByText('Отзыв опубликован.')).toBeTruthy();
  expect(api).toHaveBeenCalledWith(path + '/review-2/decision', 'POST', {
    decision: 'reject',
  });
  expect(api).toHaveBeenCalledWith(path + '/review-1/decision', 'POST', {
    decision: 'approve',
  });
});

test('revoked access clears pending review text and prevents repeat decisions', async () => {
  let revoke!: (error: Error) => void;
  const pending = new Promise((_, reject) => {
    revoke = reject;
  });
  vi.mocked(api).mockImplementation(async (_, method) =>
    method === 'POST' ? pending : { items: [review], page: 1, hasMore: false },
  );
  render(<ProfessionalReviewQueue />);
  const publish = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Опубликовать отзыв',
  });
  fireEvent.click(publish);
  fireEvent.click(publish);
  expect(publish.disabled).toBe(true);
  await act(async () => {
    revoke(new ApiError('Доступ запрещён', 403));
  });
  expect(screen.getByRole('alert').textContent).toContain(
    'Доступ к отзывам завершился',
  );
  expect(screen.queryByText(review.text)).toBeNull();
  expect(
    vi.mocked(api).mock.calls.filter(([, method]) => method === 'POST'),
  ).toHaveLength(1);
});
