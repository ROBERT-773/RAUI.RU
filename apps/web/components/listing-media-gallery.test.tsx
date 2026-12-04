import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ListingMediaGallery from './listing-media-gallery';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('only removable files emit a deletion after confirmation', () => {
  const photo = { id: 'failed', kind: 'photo', state: 'failed' };
  const onRemove = vi.fn();
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  render(
    <ListingMediaGallery
      media={[photo, { id: 'queued', kind: 'photo', state: 'queued' }]}
      photoCount={2}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onRemove={onRemove}
    />,
  );
  expect(
    screen.getByText('Принято сервером · В очереди на обработку'),
  ).toBeTruthy();
  const remove = screen.getByRole('button', { name: 'Удалить фото с ошибкой' });
  expect(screen.getAllByRole('button')).toHaveLength(1);
  fireEvent.click(remove);
  expect(onRemove).not.toHaveBeenCalled();
  fireEvent.click(remove);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenLastCalledWith(
    'Удалить «Фотография 1» из объявления?',
  );
  expect(onRemove).toHaveBeenCalledWith(photo);
});

test('counts ready, pending and failed photos independently of plans and names the exact removal', () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const media = [
    { id: 'one', kind: 'photo', state: 'ready' },
    { id: 'two', kind: 'photo', state: 'queued' },
    { id: 'three', kind: 'photo', state: 'failed' },
    { id: 'four', kind: 'photo', state: 'processing' },
    { id: 'plan', kind: 'floor_plan', state: 'ready' },
  ];
  render(
    <ListingMediaGallery
      media={media}
      photoCount={4}
      refreshNeeded={false}
      localFiles={{ three: new File(['test'], 'кухня.webp') }}
      editable
      removalDisabled={false}
      onRemove={vi.fn()}
    />,
  );
  expect(screen.getByText('Загружено фотографий: 4 из 21.')).toBeTruthy();
  expect(screen.getByText('Планировок: 1.')).toBeTruthy();
  const summary = screen.getByText(/Готовые фото: 1/).textContent;
  expect(summary).toContain('осталось: 4');
  expect(summary).toContain('В очереди или обработке: 2');
  expect(summary).toContain('С ошибкой: 1');
  fireEvent.click(
    screen.getByRole('button', { name: 'Удалить фото с ошибкой' }),
  );
  expect(confirm).toHaveBeenLastCalledWith(
    'Удалить фото 3 «кухня.webp» из объявления?',
  );
});
