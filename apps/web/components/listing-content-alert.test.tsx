import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ListingImageError } from '../lib/client';
import {
  RejectedPhoto,
  useListingContentWarning,
} from './listing-content-alert';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

test('only people and vehicles have temporary thumbnails, released on dismissal or reset', () => {
  const dismiss = vi.fn();
  const createObjectURL = vi.fn((file: File) => 'blob:' + file.name);
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  const codes = [
    'PROHIBITED_IMAGE',
    'PERSON_IN_IMAGE',
    'VEHICLE_IN_IMAGE',
    'NOT_REAL_ESTATE',
  ] as const;
  const photos = codes.map((code, index) => (
    <RejectedPhoto
      key={code}
      file={new File(['test'], code + '.jpg', { type: 'image/jpeg' })}
      position={index + 1}
      issue={new ListingImageError(false, code)}
      onDismiss={dismiss}
    />
  ));
  const { rerender, unmount } = render(<>{photos}</>);
  const alerts = screen.getAllByRole('alert');
  expect(alerts).toHaveLength(4);
  expect(alerts[1]!.textContent).toContain('Нарушение: присутствие людей');
  expect(alerts[1]!.textContent).toContain(
    'Пожалуйста, загрузите фото без людей.',
  );
  expect(alerts[1]!.textContent).toContain(
    'Файл 2 отклонён · PERSON_IN_IMAGE.jpg',
  );
  expect(alerts[2]!.textContent).toContain(
    'На фотографии обнаружен автомобиль.',
  );
  expect(alerts[3]!.textContent).toContain('Загрузите фото квартиры');
  expect(createObjectURL.mock.calls.map(([file]) => file.name)).toEqual([
    'PERSON_IN_IMAGE.jpg',
    'VEHICLE_IN_IMAGE.jpg',
  ]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Убрать «PERSON_IN_IMAGE.jpg»' }),
  );
  expect(dismiss).toHaveBeenCalledOnce();
  rerender(<>{photos.filter((_, index) => index !== 1)}</>);
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith(
    'blob:PERSON_IN_IMAGE.jpg',
  );
  unmount();
  expect(revokeObjectURL).toHaveBeenLastCalledWith('blob:VEHICLE_IN_IMAGE.jpg');
});

test('a late check cannot replace a newer verdict and the preview makes no publication request', async () => {
  vi.useFakeTimers();
  let resolve!: (value: { blocked: boolean; message: string }) => void;
  const slow = new Promise<{ blocked: boolean; message: string }>((done) => {
    resolve = done;
  });
  vi.mocked(api)
    .mockReturnValueOnce(slow)
    .mockResolvedValueOnce({ blocked: true, message: 'Исправьте описание.' });
  const { result, rerender, unmount } = renderHook(
    (description: string) =>
      useListingContentWarning('Название', description, true),
    { initialProps: 'Первая версия' },
  );
  const wait = async (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await wait(300);
  rerender('Вторая версия');
  await wait(300);
  expect(api).not.toHaveBeenCalled();
  await wait(200);
  expect(api).toHaveBeenCalledWith(
    'v1/listings/content-check',
    'POST',
    { title: 'Название', description: 'Вторая версия' },
    expect.objectContaining({ requireSession: true }),
  );
  rerender('Третья версия');
  expect(vi.mocked(api).mock.calls[0]?.[3]?.signal?.aborted).toBe(true);
  await wait(500);
  expect(result.current).toBe('Исправьте описание.');
  await act(async () =>
    resolve({ blocked: true, message: 'Устаревший ответ.' }),
  );
  expect(result.current).toBe('Исправьте описание.');
  rerender('Исправленная версия');
  expect(result.current).toBe('');
  unmount();
  await wait(500);
  expect(api).toHaveBeenCalledTimes(2);
});
