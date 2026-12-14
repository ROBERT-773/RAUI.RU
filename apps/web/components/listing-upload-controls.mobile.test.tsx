import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import ListingUploadControl from './listing-upload-controls';

afterEach(cleanup);

function input(name: string) {
  return screen.getByLabelText<HTMLInputElement>(name, {
    selector: 'input[type=file]',
  });
}

test.each([true, false])(
  'gallery, camera and file browser use independent native pickers (dropzone %s)',
  async (dropzone) => {
    const user = userEvent.setup();
    const onFiles = vi.fn();
    render(
      <ListingUploadControl
        kind="photo"
        disabled={false}
        onFiles={onFiles}
        dropzone={dropzone}
      />,
    );
    const gallery = input('Добавить фотографию');
    const camera = input('Снять фото');
    const browse = input('Выбрать файлы на устройстве');

    expect(gallery.accept).toBe('image/*');
    expect(gallery.multiple).toBe(true);
    expect(gallery.hasAttribute('capture')).toBe(false);
    expect(camera.accept).toBe('image/*');
    expect(camera.multiple).toBe(false);
    expect(camera.getAttribute('capture')).toBe('environment');
    expect(browse.hasAttribute('accept')).toBe(false);
    expect(browse.hasAttribute('capture')).toBe(false);
    expect(browse.multiple).toBe(true);
    for (const picker of [gallery, camera, browse]) {
      expect(picker.dataset.mediaKind).toBe('photo');
    }

    const first = new File(['a'], 'first.jpg', { type: 'image/jpeg' });
    const second = new File(['b'], 'second.heic', { type: 'image/heic' });
    const unknown = new File(['c'], 'local.png');
    await user.upload(gallery, [first, second]);
    expect(onFiles).toHaveBeenNthCalledWith(1, [first, second]);
    expect(gallery.value).toBe('');
    await user.upload(gallery, [first, second]);
    expect(onFiles).toHaveBeenNthCalledWith(2, [first, second]);
    fireEvent.change(camera, { target: { files: [] } });
    expect(onFiles).toHaveBeenCalledTimes(2);
    await user.upload(camera, first);
    expect(onFiles).toHaveBeenNthCalledWith(3, [first]);
    expect(camera.value).toBe('');
    await user.click(screen.getByText('Открылось облако?'));
    await user.upload(browse, unknown);
    expect(onFiles).toHaveBeenNthCalledWith(4, [unknown]);
    expect(browse.value).toBe('');
  },
);

test('all photo sources follow the lock, with only one camera per gallery', () => {
  const onFiles = vi.fn();
  render(
    <>
      <ListingUploadControl kind="photo" disabled onFiles={onFiles} />
      <ListingUploadControl
        kind="photo"
        disabled
        suggestion={{ title: 'Кухня', inputLabel: 'Добавить фото кухни' }}
        onFiles={onFiles}
      />
      <ListingUploadControl
        kind="floor_plan"
        disabled={false}
        onFiles={onFiles}
      />
    </>,
  );
  const file = new File(['image'], 'image.png', { type: 'image/png' });
  for (const picker of [
    input('Добавить фотографию'),
    input('Снять фото'),
    input('Выбрать файлы на устройстве'),
    input('Добавить фото кухни'),
  ]) {
    expect(picker.disabled).toBe(true);
    fireEvent.change(picker, { target: { files: [file] } });
  }
  expect(onFiles).not.toHaveBeenCalled();
  const plan = input('Добавить планировку');
  expect(plan.dataset.mediaKind).toBe('floor_plan');
  expect(plan.multiple).toBe(false);
  expect(plan.hasAttribute('capture')).toBe(false);
  expect(plan.accept).toBe('image/jpeg,image/png,image/webp');
});

test('desktop drag and drop keeps the complete selection in order', () => {
  const onFiles = vi.fn();
  render(
    <ListingUploadControl
      kind="photo"
      dropzone
      disabled={false}
      onFiles={onFiles}
    />,
  );
  const files = [new File(['a'], 'a.png'), new File(['b'], 'b.jpg')];
  const group = screen.getByRole('group', { name: 'Загрузка фотографий' });
  const dataTransfer = { types: ['Files'], files };
  fireEvent.dragOver(group, { dataTransfer });
  expect(group.dataset.dragging).toBe('true');
  fireEvent.drop(group, { dataTransfer });
  expect(group.dataset.dragging).toBeUndefined();
  expect(onFiles).toHaveBeenCalledExactlyOnceWith(files);
});
