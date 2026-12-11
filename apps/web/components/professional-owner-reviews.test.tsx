import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../lib/client';
import type { OwnedProfessionalReview } from '../lib/professional-reviews';
import ProfessionalOwnerReviews from './professional-owner-reviews';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

const profile = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Профиль РАУИ',
  published: true,
};
const review: OwnedProfessionalReview = {
  id: '22222222-2222-4222-8222-222222222222',
  authorName: 'Клиент',
  rating: 4,
  text: 'Текст клиента',
  createdAt: '2026-12-11T13:00:00Z',
  ownerReply: null,
  appeal: null,
};
const apiPath = 'v1/account/professional-reviews/' + profile.id;
const detail = apiPath + '/' + review.id;
const request = vi.mocked(api);
const page = (items: OwnedProfessionalReview[]) => ({
  items,
  rating: 4,
  reviewCount: items.length,
  hasMore: false,
  page: 1,
});
function open() {
  render(
    <ProfessionalOwnerReviews profile={profile} agency={false}>
      <p>Поля профиля</p>
    </ProfessionalOwnerReviews>,
  );
}
function menu() {
  fireEvent.click(
    screen.getByRole('button', { name: 'Действия: отзыв Клиент' }),
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('a score without a comment has its own count and can be challenged', async () => {
  request.mockResolvedValue({
    ...page([{ ...review, text: '' }]),
    writtenReviewCount: 0,
  });
  open();
  await screen.findByText('Оценка без комментария');
  expect(screen.getByText('Оценки (1)')).toBeTruthy();
  expect(screen.getByText('Отзывы (0)')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Действия: оценка Клиент' }),
  );
  expect(
    screen.getByRole('button', { name: 'Обжаловать: Клиент' }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ответить: Клиент' })).toBeNull();
});

test('a concurrent reply preserves the draft and only retries with the new version after confirmation', async () => {
  const latest = {
    ...review,
    ownerReply: {
      text: 'Ответ из другой вкладки',
      createdAt: review.createdAt,
      version: 1,
    },
  };
  request.mockImplementation(async (path, method, data) => {
    if (path === apiPath + '?page=1') return page([review]);
    if (path === detail) return latest;
    if (path === detail + '/reply' && method === 'PATCH') {
      const { text, version } = data as { text: string; version: number };
      if (version === 0) throw new ApiError('Conflict', 409);
      return {
        ...latest,
        ownerReply: { ...latest.ownerReply, text, version: 2 },
      };
    }
    throw new Error('Unexpected request');
  });
  open();
  await screen.findByText(review.text);
  expect(
    screen.getByRole('link', { name: 'Как на сайте' }).getAttribute('href'),
  ).toBe('/professionals/' + profile.id + '#professional-reviews');
  menu();
  fireEvent.click(screen.getByRole('button', { name: 'Ответить: Клиент' }));
  const reply = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Публичный ответ',
  });
  expect(reply).toBe(document.activeElement);
  fireEvent.change(reply, { target: { value: 'Свой текст ответа' } });
  const submit = screen.getByRole('button', { name: 'Опубликовать ответ' });
  fireEvent.click(submit);
  await screen.findByText(latest.ownerReply.text);
  expect(reply.value).toBe('Свой текст ответа');
  expect(
    request.mock.calls.filter(([, method]) => method === 'PATCH'),
  ).toHaveLength(1);
  fireEvent.click(submit);
  await screen.findByText('Ответ опубликован.');
  expect(screen.getByText('Свой текст ответа')).toBeTruthy();
  expect(request).toHaveBeenLastCalledWith(
    detail + '/reply',
    'PATCH',
    { version: 1, text: 'Свой текст ответа' },
    { requireSession: true },
  );
});

test('submitting an appeal shows the pending status and keeps the original review until a decision', async () => {
  const reason = 'Причина обращения по отзыву';
  const pending = {
    ...review,
    appeal: {
      state: 'pending',
      reason,
      explanation: null,
      createdAt: review.createdAt,
      decidedAt: null,
    },
  };
  request.mockImplementation(async (path) => {
    if (path === apiPath + '?page=1') return page([review]);
    if (path === detail + '/appeal') return pending;
    throw new Error('Unexpected request');
  });
  open();
  await screen.findByText(review.text);
  menu();
  fireEvent.click(screen.getByRole('button', { name: 'Обжаловать: Клиент' }));
  const dialog = within(
    screen.getByRole('dialog', { name: 'Обжаловать отзыв' }),
  );
  fireEvent.change(dialog.getByRole('textbox', { name: 'Причина жалобы' }), {
    target: { value: reason },
  });
  fireEvent.click(dialog.getByRole('button', { name: 'Отправить жалобу' }));
  await screen.findByText('Жалоба на рассмотрении');
  expect(screen.getByText(reason)).toBeTruthy();
  expect(screen.getByText(review.text)).toBeTruthy();
  expect(request).toHaveBeenLastCalledWith(
    detail + '/appeal',
    'POST',
    { reason },
    { requireSession: true },
  );
});

test('a removed review shows the resolution in the cabinet without the old public text or actions', async () => {
  const removed: OwnedProfessionalReview = {
    ...review,
    ownerReply: {
      text: 'Прежний публичный ответ',
      createdAt: review.createdAt,
      version: 1,
    },
    appeal: {
      state: 'removed',
      reason: 'Личная причина обращения',
      explanation: 'Объяснение поддержки',
      createdAt: review.createdAt,
      decidedAt: review.createdAt,
    },
  };
  request.mockResolvedValue(page([removed]));
  open();
  await screen.findByText('Отзыв удалён');
  expect(screen.queryByText(review.text)).toBeNull();
  expect(screen.queryByText(removed.ownerReply!.text)).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Действия: отзыв Клиент' }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Подробнее' }));
  expect(screen.getByText('Объяснение поддержки')).toBeTruthy();
});

test('the compact profile shows two reviews until the owner expands the list', async () => {
  request.mockResolvedValue(
    page([
      review,
      { ...review, id: 'second', authorName: 'Второй клиент' },
      { ...review, id: 'third', authorName: 'Третий клиент' },
    ]),
  );
  open();
  await screen.findByText('Второй клиент');
  expect(screen.queryByRole('heading', { name: 'Третий клиент' })).toBeNull();
  const expand = screen.getByRole('button', { name: 'Все отзывы' });
  fireEvent.click(expand);
  expect(expand.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('heading', { name: 'Третий клиент' })).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Действия: отзыв Третий клиент' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Ответить: Третий клиент' }),
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Публичный ответ' }), {
    target: { value: 'Черновик ответа' },
  });
  fireEvent.click(expand);
  expect(screen.queryByRole('heading', { name: 'Третий клиент' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Публичный ответ' })).toBeNull();
  fireEvent.click(expand);
  expect(
    screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Публичный ответ',
    }).value,
  ).toBe('Черновик ответа');
});
