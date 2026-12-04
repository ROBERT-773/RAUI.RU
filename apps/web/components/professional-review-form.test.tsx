import { renderToString } from 'react-dom/server';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  expect(screen.queryByLabelText('Отзыв')).toBeNull();
  fireEvent.click(screen.getByText('Оставить отзыв'));
  fireEvent.change(screen.getByLabelText('Оценка'), { target: { value: '4' } });
  fireEvent.change(screen.getByLabelText('Отзыв'), {
    target: { value: ' Хорошо прошёл показ. ' },
  });
}
test('submits a signed-in customer review for moderation and confirms a pending response', async () => {
  send.mockResolvedValue({ state: 'pending' });
  writeReview();
  fireEvent.change(screen.getByLabelText('Подпись (необязательно)'), {
    target: { value: ' Анна ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить отзыв' }));
  await screen.findByText('Отзыв отправлен на модерацию.');
  expect(send).toHaveBeenCalledWith(
    'v1/search/professionals/one/reviews',
    'POST',
    { rating: 4, text: 'Хорошо прошёл показ.', authorName: 'Анна' },
    { requireSession: true },
  );
  expect(screen.getByLabelText<HTMLTextAreaElement>('Отзыв').value).toBe('');
});
test('a failed submission retains the written text', async () => {
  send.mockRejectedValue(new ApiError('unavailable', 503));
  writeReview();
  fireEvent.click(screen.getByRole('button', { name: 'Отправить отзыв' }));
  await screen.findByText('unavailable');
  expect(screen.getByLabelText<HTMLTextAreaElement>('Отзыв').value.trim()).toBe(
    'Хорошо прошёл показ.',
  );
});

test('server-rendered markup waits for an interactive editor before accepting a review', () => {
  const host = document.createElement('div');
  host.innerHTML = renderToString(<ProfessionalReviewForm profileId="one" />);
  expect(host.querySelector('form')).toBeNull();
  expect(host.querySelector('button')?.disabled).toBe(true);
});
