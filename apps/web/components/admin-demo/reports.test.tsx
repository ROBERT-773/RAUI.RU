import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { StaffMode } from './common';
import type { Complaint, Desk } from './model';
import { ReportDetails } from './reports';

afterEach(cleanup);

const complaint: Complaint = {
  id: 'report-1',
  category: 'Некорректное описание',
  object: 'Квартира',
  body: 'В описании указана другая площадь.',
  reporter: 'Заявитель тестовой жалобы',
  date: '16.12.2026, 12:00',
  owner: 'owner-1',
  author: 'Тестовый автор',
  listingId: 'listing-1',
  title: 'Тестовая квартира',
  price: '50 000 ₽',
  address: 'Тестовая улица, 1',
  status: 'open',
};

function details(report: Complaint = complaint) {
  const hide = vi.fn();
  const run = vi.fn<Desk['run']>().mockResolvedValue({});
  const desk: Desk = {
    tab: 'reports',
    target: report.id,
    view: {
      me: {
        id: 'moderator-1',
        name: 'Тестовый модератор',
        email: 'moderator@example.test',
        role: 'moderator',
        rights: ['reports'],
      },
      complaints: [report],
      threads: [],
      macros: [],
      queue: [],
    },
    unreadChats: 0,
    open: vi.fn(),
    go: vi.fn(),
    busy: false,
    run,
  };
  const panel = (busy: boolean) => (
    <StaffMode.Provider value={true}>
      <ReportDetails {...desk} busy={busy} id={report.id} hide={hide} />
    </StaffMode.Provider>
  );
  const { rerender } = render(panel(false));
  return { hide, run, setBusy: (busy: boolean) => rerender(panel(busy)) };
}

function answerForm() {
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: /Ответ заявителю/,
  });
  const send = screen.getByRole<HTMLButtonElement>('button', {
    name: /Ответить и закрыть жалобу/,
  });
  return { field, send };
}

test('staff reply explains what happens to the listing and rejects whitespace', () => {
  const { run, hide } = details();
  const { field, send } = answerForm();
  expect(field.labels[0]?.textContent).toContain('*');
  expect(field.required).toBe(true);
  expect(field.maxLength).toBe(2000);
  expect(field.form?.textContent).toMatch(/объявление/i);
  expect(send.disabled).toBe(true);
  fireEvent.change(field, { target: { value: '  \n\t ' } });
  expect(send.disabled).toBe(true);
  fireEvent.submit(field.form!);
  expect(run).not.toHaveBeenCalled();
  expect(hide).not.toHaveBeenCalled();
});

test('staff cannot change or resend a non-empty reply while busy', () => {
  const { setBusy, run } = details();
  const { field, send } = answerForm();
  fireEvent.change(field, { target: { value: 'Проверили описание.' } });
  expect(send.disabled).toBe(false);
  setBusy(true);
  expect(field.readOnly || field.disabled).toBe(true);
  expect(send.disabled).toBe(true);
  fireEvent.click(send);
  expect(run).not.toHaveBeenCalled();
  setBusy(false);
  expect(field.readOnly || field.disabled).toBe(false);
  expect(send.disabled).toBe(false);
});

test('a failed staff reply preserves the draft and a successful retry closes the report', async () => {
  const { run, hide } = details();
  run.mockResolvedValueOnce(undefined);
  const { field, send } = answerForm();
  const draft = '  Проверили площадь.\nОписание уточнили.  ';
  fireEvent.change(field, { target: { value: draft } });
  fireEvent.click(send);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent?.trim()).toBeTruthy();
  expect(hide).not.toHaveBeenCalled();
  expect(field.value).toBe(draft);
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0]?.[0]).toMatchObject({
    op: 'reply',
    id: complaint.id,
    text: draft.trim(),
  });

  fireEvent.click(send);
  await waitFor(() => expect(hide).toHaveBeenCalledTimes(1));
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls[1]?.[0]).toMatchObject({
    op: 'reply',
    id: complaint.id,
    text: draft.trim(),
  });
});

test('a resolved complaint displays the sent reply without another reply form', () => {
  const reply = 'Площадь в описании исправлена.';
  details({ ...complaint, status: 'resolved', reply });
  expect(screen.getByText(reply)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(
    screen.queryByRole('button', { name: /Ответить и закрыть/ }),
  ).toBeNull();
});
