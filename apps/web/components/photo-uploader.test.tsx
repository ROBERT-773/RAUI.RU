import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import PhotoUploader, { type StoredUploaderPhoto } from './photo-uploader';

const storedPhotos: readonly StoredUploaderPhoto[] = [
  { id: 'one', name: 'Фасад.jpg', url: '/media/facade.jpg' },
  { id: 'two', name: 'Кухня.jpg', url: '/media/kitchen.jpg' },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps stored photos first, counts them against the limit, and reports only local files', async () => {
  const createObjectURL = vi.fn(() => 'blob:local-photo');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    },
  );
  const user = userEvent.setup();
  const onChange = vi.fn();
  const onRemoveExisting = vi.fn();

  function EditorPhotos() {
    const [existingPhotos, setExistingPhotos] = useState(storedPhotos);
    return (
      <PhotoUploader
        maxPhotos={3}
        onChange={onChange}
        existingPhotos={existingPhotos}
        onRemoveExisting={(id) => {
          onRemoveExisting(id);
          setExistingPhotos((photos) =>
            photos.filter((photo) => photo.id !== id),
          );
        }}
      />
    );
  }

  render(<EditorPhotos />);

  const list = screen.getByRole('list', { name: 'Добавленные фотографии' });
  expect(screen.getByText('2 из 3')).toBeTruthy();
  expect(screen.getByText('Обложка').closest('li')?.textContent).toContain(
    'Фасад.jpg',
  );
  expect(onChange).not.toHaveBeenCalled();

  const localFile = new File(['image'], 'Гостиная.jpg', { type: 'image/jpeg' });
  const extraFile = new File(['image'], 'Балкон.jpg', { type: 'image/jpeg' });
  await user.upload(screen.getByLabelText('Файлы фотографий'), [
    localFile,
    extraFile,
  ]);
  await waitFor(() =>
    expect(onChange).toHaveBeenCalledExactlyOnceWith([localFile]),
  );
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('p')?.textContent),
  ).toEqual(['Фасад.jpg', 'Кухня.jpg', 'Гостиная.jpg']);
  expect(screen.getByText('3 из 3')).toBeTruthy();
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Выбрать фотографии',
    }).disabled,
  ).toBe(true);
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(localFile);

  await user.click(
    screen.getByRole('button', { name: 'Удалить фото Фасад.jpg' }),
  );
  expect(onRemoveExisting).toHaveBeenCalledExactlyOnceWith('one');
  expect(screen.getByText('2 из 3')).toBeTruthy();
  expect(screen.getByText('Обложка').closest('li')?.textContent).toContain(
    'Кухня.jpg',
  );
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(revokeObjectURL).not.toHaveBeenCalledWith(storedPhotos[0]?.url);

  await user.click(
    screen.getByRole('button', { name: 'Удалить фото Гостиная.jpg' }),
  );
  expect(onChange).toHaveBeenLastCalledWith([]);
  expect(onRemoveExisting).toHaveBeenCalledTimes(1);
});

it('has no remove controls for stored photos without a removal callback', () => {
  render(<PhotoUploader existingPhotos={storedPhotos} />);

  expect(screen.getByText('2 из 21')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Удалить фото/ })).toBeNull();
  expect(screen.getByText('Обложка').closest('li')?.textContent).toContain(
    'Фасад.jpg',
  );
});
