import { renderToString } from 'react-dom/server';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ProfessionalReviewForm } from './professional-review-form';
import { api, ApiError } from '../lib/client';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
const send = vi.mocked(api);
afterEach(() => {
  cleanup();
  send.mockReset();
});
function writeReview() {
  render(<ProfessionalReviewForm profileId="one" />);
  expect(send).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Отзыв (необязательно)')).toBeNull();
  fireEvent.click(screen.getByText('Оставить отзыв'));
  fireEvent.change(screen.getByLabelText('Оценка'), { target: { value: '4' } });
  fireEvent.change(screen.getByLabelText('Отзыв (необязательно)'), {
    target: { value: ' Хорошо прошёл показ. ' },
  });
}
function reopenReview() {
  fireEvent.click(screen.getByRole('button', { name: 'Свернуть форму' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Оставить отзыв' }));
}

test('collapsing a review keeps its fields until a successful submission', async () => {
  writeReview();
  const author = ' Анна ';
  fireEvent.change(screen.getByLabelText('Подпись (необязательно)'), {
    target: { value: author },
  });
  const values = () => [
    screen.getByLabelText<HTMLSelectElement>('Оценка').value,
    screen.getByLabelText<HTMLTextAreaElement>('Отзыв (необязательно)').value,
    screen.getByLabelText<HTMLInputElement>('Подпись (необязательно)').value,
  ];
  const draft = ['4', ' Хорошо прошёл показ. ', author];
  for (let i = 0; i < 3; i++) {
    reopenReview();
    expect(values()).toEqual(draft);
  }
  expect(send).not.toHaveBeenCalled();
  send.mockRejectedValueOnce(new ApiError('unavailable', 503));
  fireEvent.click(screen.getByRole('button', { name: 'Отправить оценку' }));
  await screen.findByText('unavailable');
  reopenReview();
  expect(values()).toEqual(draft);
  send.mockResolvedValueOnce({ state: 'pending' });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить оценку' }));
  await screen.findByText('Отзыв отправлен на модерацию.');
  reopenReview();
  expect(values()).toEqual(['', '', '']);
});

test('a different professional starts with a blank review', () => {
  const { rerender } = render(<ProfessionalReviewForm profileId="first" />);
  fireEvent.click(screen.getByText('Оставить отзыв'));
  fireEvent.change(screen.getByLabelText('Отзыв (необязательно)'), {
    target: { value: 'Первый показ' },
  });
  fireEvent.click(screen.getByText('Свернуть форму'));
  rerender(<ProfessionalReviewForm profileId="second" />);
  fireEvent.click(screen.getByText('Оставить отзыв'));
  expect(
    screen.getByLabelText<HTMLTextAreaElement>('Отзыв (необязательно)').value,
  ).toBe('');
});

test('submits a signed-in customer review for moderation and confirms a pending response', async () => {
  send.mockResolvedValue({ state: 'pending' });
  writeReview();
  fireEvent.change(screen.getByLabelText('Подпись (необязательно)'), {
    target: { value: ' Анна ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить оценку' }));
  await screen.findByText('Отзыв отправлен на модерацию.');
  expect(send).toHaveBeenCalledWith(
    'v1/search/professionals/one/reviews',
    'POST',
    { rating: 4, text: 'Хорошо прошёл показ.', authorName: 'Анна' },
    { requireSession: true },
  );
  expect(
    screen.getByLabelText<HTMLTextAreaElement>('Отзыв (необязательно)').value,
  ).toBe('');
});
test('a failed submission retains the written text', async () => {
  send.mockRejectedValue(new ApiError('unavailable', 503));
  writeReview();
  fireEvent.click(screen.getByRole('button', { name: 'Отправить оценку' }));
  await screen.findByText('unavailable');
  expect(
    screen
      .getByLabelText<HTMLTextAreaElement>('Отзыв (необязательно)')
      .value.trim(),
  ).toBe('Хорошо прошёл показ.');
});

test('a score with only whitespace in the optional comment submits a rating', async () => {
  send.mockResolvedValue({ state: 'pending' });
  render(<ProfessionalReviewForm profileId="one" initiallyOpen />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Оценка' }), {
    target: { value: '3' },
  });
  const comment = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Отзыв (необязательно)',
  });
  expect(comment.required).toBe(false);
  fireEvent.change(comment, { target: { value: ' \n ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить оценку' }));
  await screen.findByText('Оценка отправлена на модерацию.');
  expect(send).toHaveBeenCalledWith(
    'v1/search/professionals/one/reviews',
    'POST',
    { rating: 3 },
    { requireSession: true },
  );
});

test('server-rendered markup waits for an interactive editor before accepting a review', () => {
  const host = document.createElement('div');
  host.innerHTML = renderToString(<ProfessionalReviewForm profileId="one" />);
  expect(host.querySelector('form')).toBeNull();
  expect(host.querySelector('button')?.disabled).toBe(true);
});

test('opening directly focuses the score without sending a review and allows closing', async () => {
  const host = document.createElement('div');
  host.innerHTML = renderToString(
    <ProfessionalReviewForm profileId="one" initiallyOpen />,
  );
  expect(
    host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled,
  ).toBe(true);
  render(<ProfessionalReviewForm profileId="one" initiallyOpen />);
  const rating = screen.getByRole('combobox', { name: 'Оценка' });
  await waitFor(() => expect(document.activeElement).toBe(rating));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Свернуть форму' }));
  expect(screen.queryByRole('combobox', { name: 'Оценка' })).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
