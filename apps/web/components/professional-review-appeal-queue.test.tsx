import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import ProfessionalReviewAppealQueue from './professional-review-appeal-queue';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

const endpoint = 'v1/admin/professional-review-appeals';
const item = {
  id: 'review-1',
  profileId: 'profile-1',
  profileName: 'Ирина Волкова',
  authorName: 'Олег',
  rating: 2,
  createdAt: '2026-12-10T09:00:00Z',
  text: 'Специалист опоздал на просмотр.',
  ownerReply: {
    text: 'Стороны согласовали другое время.',
    createdAt: '2026-12-10T09:30:00Z',
    version: 1,
  },
  appeal: {
    state: 'pending',
    reason: 'Посещение объекта не назначалось.',
    explanation: null,
    createdAt: '2026-12-11T09:00:00Z',
    decidedAt: null,
  },
};
const page = (items: (typeof item)[]) => ({ items, page: 1, hasMore: false });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function openDecision() {
  const card = within(
    await screen.findByRole('article', { name: item.profileName }),
  );
  fireEvent.click(card.getByRole('button', { name: 'Рассмотреть жалобу' }));
  return card;
}

test.each([
  ['dismiss', 'Отклонить жалобу', 'Жалоба отклонена. Отзыв остаётся на сайте.'],
  ['remove', 'Удалить отзыв', 'Отзыв удалён с сайта.'],
])(
  'requires an explanation and sends a %s decision for the selected review',
  async (decision, label, confirmation) => {
    let decided = false;
    vi.mocked(api).mockImplementation(async (_, method) => {
      if (method === 'POST') {
        decided = true;
        return {};
      }
      return page(decided ? [] : [item]);
    });
    render(<ProfessionalReviewAppealQueue />);
    const card = await openDecision();
    expect(card.getByText(item.text)).toBeTruthy();
    expect(card.getByText(item.ownerReply.text)).toBeTruthy();
    expect(card.getByText(item.appeal.reason)).toBeTruthy();
    const explanation = card.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Обоснование решения',
    });
    expect(document.activeElement).toBe(explanation);
    expect(explanation.maxLength).toBe(2000);
    const submit = card.getByRole<HTMLButtonElement>('button', { name: label });
    expect(submit.disabled).toBe(true);
    fireEvent.change(explanation, { target: { value: '   ' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(explanation, {
      target: { value: '  Проверены материалы. ' },
    });
    fireEvent.click(submit);
    await screen.findByText(confirmation);
    expect(await screen.findByText('Жалоб на рассмотрении нет.')).toBeTruthy();
    expect(api).toHaveBeenCalledWith(endpoint + '/review-1/decision', 'POST', {
      decision,
      explanation: 'Проверены материалы.',
    });
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: 'Жалобы на отзывы' }),
    );
  },
);

test('preserves the typed explanation on retry and reconciles a competing decision', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(page([item]))
    .mockRejectedValueOnce(new ApiError('Unavailable', 503))
    .mockRejectedValueOnce(new ApiError('Already decided', 409))
    .mockResolvedValueOnce(page([]));
  render(<ProfessionalReviewAppealQueue />);
  const card = await openDecision();
  const explanation = card.getByRole<HTMLTextAreaElement>('textbox');
  fireEvent.change(explanation, { target: { value: 'Материалы проверены.' } });
  const remove = card.getByRole<HTMLButtonElement>('button', {
    name: 'Удалить отзыв',
  });
  fireEvent.click(remove);
  expect(await card.findByRole('alert')).toBeTruthy();
  expect(explanation.value).toBe('Материалы проверены.');
  fireEvent.click(remove);
  expect(await screen.findByText('Жалоб на рассмотрении нет.')).toBeTruthy();
  expect(
    screen.getByText('Очередь обновлена. Проверьте список жалоб.'),
  ).toBeTruthy();
  expect(vi.mocked(api).mock.calls).toEqual([
    [endpoint + '?page=1'],
    [
      endpoint + '/review-1/decision',
      'POST',
      { decision: 'remove', explanation: 'Материалы проверены.' },
    ],
    [
      endpoint + '/review-1/decision',
      'POST',
      { decision: 'remove', explanation: 'Материалы проверены.' },
    ],
    [endpoint + '?page=1'],
  ]);
});

test('a read-only staff member sees the appeal without decision controls', async () => {
  vi.mocked(api).mockResolvedValue({ ...page([item]), canDecide: false });
  render(<ProfessionalReviewAppealQueue />);
  expect(await screen.findByText(item.appeal.reason)).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Рассмотреть жалобу' }),
  ).toBeNull();
});

test('clears loaded review text when the staff session is revoked', async () => {
  vi.mocked(api)
    .mockResolvedValueOnce(page([item]))
    .mockRejectedValueOnce(new ApiError('Unauthorized', 401));
  render(<ProfessionalReviewAppealQueue />);
  const card = await openDecision();
  fireEvent.change(card.getByRole('textbox'), {
    target: { value: 'Проверено.' },
  });
  fireEvent.click(card.getByRole('button', { name: 'Удалить отзыв' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(item.appeal.reason)).toBeNull();
});
