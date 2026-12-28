import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import ListingUploadProgress, {
  type UploadProgress,
} from './listing-upload-progress';

afterEach(cleanup);

test('names the unconfirmed file and only offers a retry for that row', () => {
  const progress: UploadProgress = {
    total: 3,
    kind: 'photo',
    files: [
      {
        key: '2',
        position: 2,
        file: new File(['2'], 'second.png'),
        phase: 'uncertain',
      },
      {
        key: '3',
        position: 3,
        file: new File(['3'], 'third.png'),
        phase: 'waiting',
      },
    ],
  };
  const retry = vi.fn();
  const cancel = vi.fn();
  render(
    <ListingUploadProgress
      progress={progress}
      disabled={false}
      onRetry={retry}
      onCancel={cancel}
    />,
  );
  expect(screen.getByRole('status').textContent).toMatch(
    /Получили подтверждение для 1 из 3 файлов.*Загрузка приостановлена/,
  );
  const failedRow = screen.getByText('second.png').closest('li')!;
  expect(within(failedRow).getByText(/Сервер не подтвердил/)).toBeTruthy();
  fireEvent.click(
    within(failedRow).getByRole('button', {
      name: 'Повторить отправку «second.png»',
    }),
  );
  expect(
    within(screen.getByText('third.png').closest('li')!).queryByRole('button'),
  ).toBeNull();
  expect(
    screen.getByText('Ожидают отправки · 1').closest('details')?.open,
  ).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: /Отменить/ }));
  expect(retry).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledOnce();
});
