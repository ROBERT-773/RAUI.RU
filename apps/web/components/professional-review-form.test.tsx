import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  ProfessionalReviewForm,
  ReviewDraftScope,
} from './professional-review-form';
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
  fireEvent.click(screen.getByRole('radio', { name: '4 из 5' }));
  fireEvent.change(screen.getByLabelText('Отзыв (необязательно)'), {
    target: { value: ' Хорошо прошёл показ. ' },
  });
}
function reopenReview() {
  fireEvent.click(screen.getByRole('button', { name: 'Свернуть форму' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Оставить отзыв' }));
}

test('the form explains sign-in, one rating and moderation before submission', () => {
  render(<ProfessionalReviewForm profileId="one" />);
  fireEvent.click(screen.getByRole('button', { name: 'Оставить отзыв' }));
  const form = screen.getByRole('radio', { name: '1 из 5' }).closest('form')!;
  expect(
    within(form).getByText(
      /войти в аккаунт.+один раз.+после одобрения модератором.+Рейтинг может быть скрыт/u,
    ),
  ).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
});

test('collapsing a review keeps its fields until a successful submission', async () => {
  writeReview();
  const author = ' Анна ';
  fireEvent.change(screen.getByLabelText('Подпись (необязательно)'), {
    target: { value: author },
  });
  const values = () => [
    screen.queryByRole<HTMLInputElement>('radio', { checked: true })?.value ??
      '',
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

test.each(['Отзыв (необязательно)', 'Подпись (необязательно)'])(
  'editing %s clears a previous confirmation but keeps the missing score hint',
  async (label) => {
    writeReview();
    send.mockResolvedValueOnce({ state: 'pending' });
    const submit = screen.getByRole('button', { name: 'Отправить оценку' });
    fireEvent.click(submit);
    const confirmation = 'Отзыв отправлен на модерацию.';
    await screen.findByText(confirmation);
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value: 'А' } });
    expect(screen.queryByText(confirmation)).toBeNull();
    fireEvent.click(submit);
    fireEvent.change(field, { target: { value: 'Анна' } });
    expect(screen.getByRole('alert').textContent).toBe(
      'Выберите оценку от 1 до 5.',
    );
    expect(send).toHaveBeenCalledTimes(1);
  },
);

test('filters preserve a draft in the same profile only, clearing it on a session change', () => {
  function tab(profileId: string, filter: string) {
    return (
      <ReviewDraftScope key={profileId}>
        <ProfessionalReviewForm
          key={filter}
          profileId={profileId}
          initiallyOpen={!filter}
        />
      </ReviewDraftScope>
    );
  }
  const { rerender } = render(tab('agent', ''));
  const fields = () =>
    screen.getAllByRole<HTMLInputElement>('textbox').map((x) => x.value);
  fireEvent.click(screen.getByRole('radio', { name: '5 из 5' }));
  fireEvent.change(screen.getByLabelText('Отзыв (необязательно)'), {
    target: { value: 'Благодарю' },
  });
  fireEvent.change(screen.getByLabelText('Подпись (необязательно)'), {
    target: { value: 'Олег' },
  });
  rerender(tab('agent', 'sale'));
  expect(fields()).toEqual(['Благодарю', 'Олег']);
  expect(
    screen.getByRole('radio', { checked: true }).getAttribute('value'),
  ).toBe('5');
  fireEvent(window, new Event('raui-session-changed'));
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByText('Оставить отзыв'));
  expect(fields()).toEqual(['', '']);
  fireEvent.change(screen.getByLabelText('Отзыв (необязательно)'), {
    target: { value: 'Личный отзыв' },
  });
  rerender(tab('agency', ''));
  expect(fields()).toEqual(['', '']);
  expect(screen.queryByRole('radio', { checked: true })).toBeNull();
  expect(send).not.toHaveBeenCalled();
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
  fireEvent.click(screen.getByRole('radio', { name: '3 из 5' }));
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
  const rating = screen.getByRole('radio', { name: '1 из 5' });
  await waitFor(() => expect(document.activeElement).toBe(rating));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Свернуть форму' }));
  expect(screen.queryByRole('radio', { name: '1 из 5' })).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

test.each([
  { kind: 'agent', title: 'Оцените агента' },
  { kind: 'agency', title: 'Оцените агентство' },
] as const)(
  'offers five keyboard-operable stars for $kind without a default score',
  async ({ kind, title }) => {
    const user = userEvent.setup();
    const recipient =
      kind === 'agency'
        ? 'Межрегиональное бюро недвижимости «Восток»'
        : 'Марина Александрова';
    render(
      <ProfessionalReviewForm
        profileId={kind}
        kind={kind}
        profileName={recipient}
        initiallyOpen
      />,
    );
    const fieldset = screen.getByRole('group', {
      name: title,
      description: recipient,
    });
    expect(within(fieldset).getByText(recipient).id).toBe(
      fieldset.getAttribute('aria-describedby'),
    );
    const stars = within(fieldset).getAllByRole<HTMLInputElement>('radio');
    expect(stars).toHaveLength(5);
    for (const [index, star] of stars.entries()) {
      expect(star.getAttribute('aria-label')).toBe(String(index + 1) + ' из 5');
      expect(star.checked).toBe(false);
    }
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('Отзыв (необязательно)')
        .placeholder,
    ).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(stars[0]));
    await user.keyboard('[Space]');
    expect(stars[0]?.checked).toBe(true);
    await user.keyboard('{ArrowRight}');
    expect(stars[0]?.checked).toBe(false);
    expect(stars[1]?.checked).toBe(true);
    await user.keyboard('{ArrowLeft}');
    expect(stars[0]?.checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Свернуть форму' }));
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Оставить отзыв' }));
    expect(screen.getByRole('group', { name: title })).toBe(fieldset);
    expect(stars[0]?.checked).toBe(true);
    await user.tab();
    expect(document.activeElement).toBe(stars[0]);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByLabelText('Отзыв (необязательно)'),
    );
    expect(send).not.toHaveBeenCalled();
  },
);

test('missing scores are flagged on submit only and can be corrected', async () => {
  render(
    <ProfessionalReviewForm profileId="agency" kind="agency" initiallyOpen />,
  );
  const submit = screen.getByRole('button', { name: 'Отправить оценку' });
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(submit);
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toBe(
    'Выберите оценку от 1 до 5.',
  );
  expect(document.activeElement).toBe(
    screen.getByRole('radio', { name: '1 из 5' }),
  );
  fireEvent.click(screen.getByRole('radio', { name: '5 из 5' }));
  expect(screen.queryByRole('alert')).toBeNull();
  send.mockResolvedValueOnce({ state: 'approved' });
  fireEvent.click(submit);
  await screen.findByText('Ваша оценка опубликована.');
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(
    'v1/search/professionals/agency/reviews',
    'POST',
    { rating: 5 },
    { requireSession: true },
  );
  expect(screen.queryByRole('radio', { checked: true })).toBeNull();
});

test.each([
  { kind: 'agent', status: 409, text: 'Вы уже оценили этого агента.' },
  { kind: 'agent', status: 403, text: 'Вы не можете оценить этого агента.' },
  { kind: 'agency', status: 409, text: 'Вы уже оценили это агентство.' },
  { kind: 'agency', status: 403, text: 'Вы не можете оценить это агентство.' },
] as const)(
  'reports $status against the right profile ($kind) and preserves the draft',
  async ({ kind, status, text }) => {
    render(
      <ProfessionalReviewForm profileId={kind} kind={kind} initiallyOpen />,
    );
    send.mockRejectedValueOnce(new ApiError('error', status));
    fireEvent.click(screen.getByRole('radio', { name: '1 из 5' }));
    fireEvent.change(screen.getByLabelText('Отзыв (необязательно)'), {
      target: { value: 'Работа с клиентом' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить оценку' }));
    await screen.findByText(text);
    expect(
      screen.getByRole('radio', { checked: true, name: '1 из 5' }),
    ).toBeTruthy();
    expect(screen.getByDisplayValue('Работа с клиентом')).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(1);
  },
);

test('keeps the submitted fields stable and blocks another submission while saving', async () => {
  let finish!: () => void;
  const result = new Promise<{ state: 'pending' }>((resolve) => {
    finish = () => resolve({ state: 'pending' });
  });
  send.mockReturnValueOnce(result);
  writeReview();
  const submit = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Отправить оценку',
  });
  fireEvent.click(submit);
  expect(submit.disabled).toBe(true);
  expect(
    screen.getByLabelText<HTMLTextAreaElement>('Отзыв (необязательно)')
      .readOnly,
  ).toBe(true);
  expect(
    screen
      .getByRole<HTMLInputElement>('radio', { name: '5 из 5' })
      .matches(':disabled'),
  ).toBe(true);
  fireEvent.click(submit);
  expect(send).toHaveBeenCalledTimes(1);
  finish();
  await screen.findByText('Отзыв отправлен на модерацию.');
  expect(submit.disabled).toBe(false);
});
