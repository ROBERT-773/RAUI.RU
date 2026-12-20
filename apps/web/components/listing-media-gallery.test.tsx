import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ListingFile } from '../lib/listing-photo-order';
import ListingMediaGallery from './listing-media-gallery';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each(['tiles', 'dropzone'] as const)(
  'owner %s gallery keeps separate upload controls for the phone library and camera',
  (photoLayout) => {
    const onAddPhotos = vi.fn();
    render(
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={[]}
        photoCount={0}
        refreshNeeded={false}
        editable
        removalDisabled={false}
        onRemove={vi.fn()}
        onAddPhotos={onAddPhotos}
      />,
    );
    const sources = screen.getByRole('group', { name: 'Загрузка фотографий' });
    const gallery = within(sources).getByLabelText<HTMLInputElement>(
      'Добавить фотографию',
    );
    const camera =
      within(sources).getByLabelText<HTMLInputElement>('Снять фото');
    expect(sources.closest('[data-creation-gallery]')).toBeNull();
    expect(gallery.accept).toBe('image/*');
    expect(gallery.multiple).toBe(true);
    expect(gallery.hasAttribute('capture')).toBe(false);
    expect(camera.getAttribute('capture')).toBe('environment');
    const files = [
      new File(['a'], 'one.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'two.jpg', { type: 'image/jpeg' }),
    ];
    fireEvent.change(gallery, { target: { files } });
    fireEvent.change(camera, { target: { files: [files[0]] } });
    expect(onAddPhotos).toHaveBeenNthCalledWith(1, files);
    expect(onAddPhotos).toHaveBeenNthCalledWith(2, [files[0]]);
  },
);

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s uploads a batch that exactly fits without asking the user to confirm',
  (photoLayout) => {
    const onAddPhotos = vi.fn();
    render(
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={[]}
        photoCount={14}
        refreshNeeded={false}
        editable
        removalDisabled={false}
        onRemove={vi.fn()}
        onAddPhotos={onAddPhotos}
      />,
    );
    const files = Array.from(
      { length: 7 },
      (_, i) => new File(['image'], `${i}.png`, { type: 'image/png' }),
    );
    fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
      target: { files },
    });
    expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith(files);
    expect(screen.queryByRole('checkbox')).toBeNull();
  },
);

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s at 14/21 preselects the first seven eligible photos, keeping all alternatives until the user confirms',
  (photoLayout) => {
    const onAddPhotos = vi.fn();
    const { container } = render(
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={[]}
        photoCount={14}
        refreshNeeded={false}
        editable
        removalDisabled={false}
        onRemove={vi.fn()}
        onAddPhotos={onAddPhotos}
      />,
    );
    const files = Array.from(
      { length: 10 },
      (_, i) =>
        new File([i === 3 ? '' : 'image'], `${i}.png`, {
          type: i === 1 ? 'text/plain' : 'image/png',
        }),
    );
    fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
      target: { files },
    });
    const chooser = screen.getByRole('group', {
      name: 'Выберите фото для свободных мест',
    });
    expect(chooser.hasAttribute('data-photo-choice')).toBe(true);
    expect(document.activeElement).toBe(chooser);
    expect(screen.queryByLabelText('Добавить фотографию')).toBeNull();
    expect(screen.queryByLabelText('Снять фото')).toBeNull();
    expect(within(chooser).getByText('Выбрано 7 из 10')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Можно добавить ещё 7 фото.',
    );
    const cards = within(chooser).getAllByRole<HTMLInputElement>('checkbox');
    expect(cards).toHaveLength(10);
    const indices = [0, 2, 4, 5, 6, 7, 8];
    expect(cards.map((card) => card.checked)).toEqual(
      files.map((_, i) => indices.includes(i)),
    );
    expect(cards[9]!.disabled).toBe(true);
    expect(onAddPhotos).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Добавить выбранные (7)' }),
    );
    expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith(
      indices.map((i) => files[i]),
    );
    expect(container.querySelector('[data-photo-choice]')).toBeNull();
  },
);

test('cancelling an oversized selection leaves all slots available and sends no files', () => {
  const onAddPhotos = vi.fn();
  render(
    <ListingMediaGallery
      media={[]}
      photoCount={20}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onRemove={vi.fn()}
      onAddPhotos={onAddPhotos}
    />,
  );
  const files = ['first.png', 'second.png'].map(
    (name) => new File([name], name, { type: 'image/png' }),
  );
  const input = screen.getByLabelText<HTMLInputElement>('Добавить фотографию');
  fireEvent.change(input, { target: { files } });
  fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
  expect(onAddPhotos).not.toHaveBeenCalled();
  expect(screen.queryByRole('checkbox')).toBeNull();
  const restored = screen.getByLabelText<HTMLInputElement>(
    'Добавить фотографию',
  );
  expect(restored.disabled).toBe(false);
  fireEvent.change(restored, { target: { files: [files[1]] } });
  expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith([files[1]]);
});

test('chooses a photo for the last available slot without opening the picker again', () => {
  const onAddPhotos = vi.fn();
  render(
    <ListingMediaGallery
      media={[]}
      photoCount={20}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onRemove={vi.fn()}
      onAddPhotos={onAddPhotos}
      photoLayout="creation"
    />,
  );
  const files = ['first.png', 'second.png'].map(
    (name) => new File([name], name, { type: 'image/png' }),
  );
  fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
    target: { files },
  });
  expect(onAddPhotos).not.toHaveBeenCalled();
  const first = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /first.png/,
  });
  const second = screen.getByRole<HTMLInputElement>('checkbox', {
    name: /second.png/,
  });
  expect(first.checked).toBe(true);
  expect(second.disabled).toBe(true);
  fireEvent.click(first);
  expect(second.disabled).toBe(false);
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Добавить выбранные (0)',
    }).disabled,
  ).toBe(true);
  fireEvent.click(second);
  expect(first.disabled).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Добавить выбранные (1)' }),
  );
  expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith([files[1]]);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a large selection only mounts one page and keeps the original file order', () => {
  const onAddPhotos = vi.fn();
  render(
    <ListingMediaGallery
      media={[]}
      photoCount={19}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onRemove={vi.fn()}
      onAddPhotos={onAddPhotos}
      photoLayout="creation"
    />,
  );
  const files = Array.from(
    { length: 25 },
    (_, i) =>
      new File(['image'], 'photo-' + i + '.png', {
        type: i === 0 ? 'text/plain' : 'image/png',
      }),
  );
  fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
    target: { files },
  });
  expect(screen.getAllByRole('checkbox')).toHaveLength(12);
  expect(screen.getByLabelText<HTMLInputElement>(/photo-0.png/).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByLabelText(/photo-1.png/));
  fireEvent.click(screen.getByRole('button', { name: 'Следующие фотографии' }));
  fireEvent.click(screen.getByLabelText(/photo-19.png/));
  fireEvent.click(
    screen.getByRole('button', { name: 'Предыдущие фотографии' }),
  );
  expect(screen.getByLabelText<HTMLInputElement>(/photo-2.png/).checked).toBe(
    true,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Добавить выбранные (2)' }),
  );
  expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith([files[2], files[19]]);
});

test('one click removes the chosen removable file without a dialog', () => {
  const photo = { id: 'failed', kind: 'photo', state: 'failed' };
  const onRemove = vi.fn();
  const confirm = vi.spyOn(window, 'confirm');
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
  expect(screen.getAllByRole('button', { name: /Удалить/ })).toHaveLength(2);
  fireEvent.click(remove);
  expect(confirm).not.toHaveBeenCalled();
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(photo);
});

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s lets the owner rotate and delete accepted and processing photos before a preview exists',
  (photoLayout) => {
    const media = ['accepted', 'queued', 'pending', 'processing'].map(
      (state) => ({
        id: state,
        state,
        kind: 'photo',
      }),
    );
    const onRemove = vi.fn();
    const onRotate = vi.fn();
    render(
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={media}
        photoCount={media.length}
        refreshNeeded={false}
        editable
        removalDisabled={false}
        onRemove={onRemove}
        onRotate={onRotate}
      />,
    );
    expect(screen.getByText(/В очереди или обработке: 4/)).toBeTruthy();
    expect(screen.getByText(/Не хватает фото для модерации: 1\./)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Повернуть/ })).toHaveLength(
      8,
    );
    media.forEach((item, index) => {
      const actions = screen.getByRole('group', {
        name: 'Действия — Фотография ' + (index + 1),
      });
      fireEvent.click(
        within(actions).getByRole('button', { name: 'Повернуть влево' }),
      );
      expect(onRotate).toHaveBeenLastCalledWith(item, 270);
      fireEvent.click(
        within(actions).getByRole('button', { name: 'Повернуть вправо' }),
      );
      expect(onRotate).toHaveBeenLastCalledWith(item, 90);
      fireEvent.click(
        within(actions).getByRole('button', { name: 'Удалить фото' }),
      );
      expect(onRemove).toHaveBeenNthCalledWith(index + 1, item);
    });
  },
);

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s keeps the action strip outside the touch editor and respects disabled and read-only access',
  (photoLayout) => {
    const photo = { id: 'one', kind: 'photo', state: 'ready', rotation: 270 };
    const media = [photo, { id: 'two', kind: 'photo', state: 'processing' }];
    const onRotate = vi.fn();
    const onRemove = vi.fn();
    const view = (
      editable: boolean,
      removalDisabled: boolean,
      angle?: number,
    ) => (
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={media}
        photoCount={media.length}
        refreshNeeded={false}
        editable={editable}
        removalDisabled={removalDisabled}
        onRemove={onRemove}
        onRotate={onRotate}
        onChangeKind={vi.fn()}
        previewRotations={angle === undefined ? {} : { one: angle }}
      />
    );
    const { rerender } = render(view(true, false));
    const strip = screen.getByRole('group', {
      name: 'Действия — Фотография 1',
    });
    const image = screen.getByRole('button', {
      name: 'Увеличить «Фотография 1»',
    });
    expect(strip.parentElement).toBe(image.closest('li'));
    const toggle = screen.getByRole('button', {
      name: 'Редактировать — Фотография 1',
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const right = within(strip).getByRole('button', {
      name: 'Повернуть вправо',
    });
    const left = within(strip).getByRole('button', { name: 'Повернуть влево' });
    fireEvent.click(right);
    expect(onRotate).toHaveBeenLastCalledWith(photo, 0);
    rerender(view(true, false, 0));
    expect(
      within(image).getByRole('img').hasAttribute('data-quarter-turn'),
    ).toBe(true);
    fireEvent.click(left);
    expect(onRotate).toHaveBeenLastCalledWith(photo, 270);
    rerender(view(true, false, 90));
    expect(
      within(image).getByRole('img').hasAttribute('data-quarter-turn'),
    ).toBe(false);
    fireEvent.click(toggle);
    fireEvent.click(right);
    expect(onRotate).toHaveBeenLastCalledWith(photo, 180);
    expect(onRemove).not.toHaveBeenCalled();
    rerender(view(true, true));
    const actions = screen.getAllByRole<HTMLButtonElement>('button', {
      name: /Повернуть|Удалить фото/,
    });
    expect(actions).toHaveLength(6);
    for (const button of actions) {
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(onRotate).toHaveBeenCalledTimes(3);
    expect(onRemove).not.toHaveBeenCalled();
    rerender(view(false, false));
    expect(
      screen.queryByRole('button', { name: /Повернуть|Удалить фото/ }),
    ).toBeNull();
  },
);

test('local thumbnail uses the absolute rotation and the ready image uses only the unsaved difference', () => {
  const file = new File(['image'], 'фасад.jpg', { type: 'image/jpeg' });
  const onRotate = vi.fn();
  const view = (state: string, angle?: number) => (
    <ListingMediaGallery
      media={[{ id: 'one', kind: 'photo', state, rotation: 90 }]}
      photoCount={1}
      editable
      refreshNeeded={false}
      removalDisabled={false}
      onRotate={onRotate}
      onRemove={vi.fn()}
      localFiles={{ one: file }}
      privatePreviews={{ one: '/private-media/one/' }}
      previewRotations={angle === undefined ? {} : { one: angle }}
    />
  );
  const { rerender } = render(view('queued'));
  const local = screen.getByRole('img', { name: 'Предпросмотр — фасад.jpg' });
  expect(local.style.transform).toBe('rotate(90deg)');
  expect(local.hasAttribute('data-quarter-turn')).toBe(true);
  rerender(view('processing', 0));
  expect(local.style.transform).toBe('rotate(0deg)');
  expect(local.hasAttribute('data-quarter-turn')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Повернуть влево' }));
  expect(onRotate).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: 'one' }),
    270,
  );
  rerender(view('processing', 270));
  expect(local.style.transform).toBe('rotate(270deg)');
  expect(screen.queryByText(/Поворот принят/)).toBeNull();
  rerender(view('ready', 270));
  const img = screen.getByRole('img', { name: 'Фотография объекта' });
  expect(img.getAttribute('src')).toMatch(
    /\/private-media\/one\/small\?rotation=90$/,
  );
  expect(img.style.transform).toBe('rotate(180deg)');
  rerender(view('ready'));
  expect(img.style.transform).toBe('');
});

function serverPhoto() {
  return screen.getByRole<HTMLImageElement>('img', {
    name: 'Фотография объекта',
  });
}

function expectPhotoSource(path: string) {
  expect(serverPhoto().src).toBe(new URL(path, location.origin).href);
}

test('a local JPEG stays visible across server processing and a failed thumbnail request until decoding succeeds', async () => {
  const create = vi.fn(() => 'blob:local-photo');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    },
  );
  const file = new File([Uint8Array.of(0xff, 0xd8, 0xff)], 'room.jpg', {
    type: 'image/jpeg',
  });
  const view = (state: string) => (
    <ListingMediaGallery
      photoLayout="creation"
      media={[
        {
          id: 'one',
          kind: 'photo',
          state,
          rotation: 90,
          variants: { small: {}, thumb: {} },
        },
      ]}
      localFiles={{ one: file }}
      privatePreviews={{ one: '/api/v1/media/active-edit/revision/one/' }}
      photoCount={1}
      editable
      refreshNeeded={false}
      removalDisabled={false}
      onRemove={vi.fn()}
    />
  );
  const { container, rerender } = render(view('processing'));
  const local = () => container.querySelector('img[src="blob:local-photo"]');
  await waitFor(() => expect(local()).not.toBeNull());
  const original = local()!;
  fireEvent.load(original);
  rerender(view('ready'));
  expectPhotoSource('/api/v1/media/active-edit/revision/one/small?rotation=90');
  expect(local()).toBe(original);
  expect(original.getAttribute('data-ready')).toBe('true');
  vi.useFakeTimers();
  fireEvent.error(serverPhoto());
  expect(local()).toBe(original);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expectPhotoSource('/api/v1/media/active-edit/revision/one/thumb?rotation=90');
  expect(local()).toBe(original);
  expect(revoke).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.load(serverPhoto());
  });
  expect(local()).toBeNull();
  expect(serverPhoto().hasAttribute('data-loading')).toBe(false);
  expect(create).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:local-photo');
});

test('a reopened draft retries a failed thumbnail once and resets on explicit retry, rotation or a change of private source', async () => {
  vi.useFakeTimers();
  const view = (rotation = 0, prefix?: string) => (
    <ListingMediaGallery
      media={[
        {
          id: 'one',
          kind: 'photo',
          state: 'ready',
          rotation,
          variants: { small: {} },
        },
      ]}
      privatePreviews={prefix ? { one: prefix } : undefined}
      photoCount={1}
      editable
      refreshNeeded={false}
      removalDisabled={false}
      onRemove={vi.fn()}
    />
  );
  const { rerender } = render(view());
  const failTwice = async () => {
    fireEvent.error(serverPhoto());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expectPhotoSource('/api/v1/media/one/small?retry=1');
    fireEvent.error(serverPhoto());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(
      screen.queryByRole('img', { name: 'Фотография объекта' }),
    ).toBeNull();
  };
  await failTwice();
  fireEvent.click(
    screen.getByRole('button', { name: /Загрузить миниатюру повторно/ }),
  );
  expectPhotoSource('/api/v1/media/one/small');
  await failTwice();
  rerender(view(90));
  expectPhotoSource('/api/v1/media/one/small?rotation=90');
  fireEvent.error(serverPhoto());
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expectPhotoSource('/api/v1/media/one/small?rotation=90&retry=1');
  fireEvent.error(serverPhoto());
  rerender(view(90, '/private/one/'));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expectPhotoSource('/private/one/small?rotation=90');
});

test('HEIC keeps its placeholder until the converted image loads instead of handing raw HEIC to the browser', async () => {
  const file = new File(
    [Uint8Array.of(0, 0, 0, 20), 'ftypheic', Uint8Array.of(0, 0, 0, 0), 'mif1'],
    'room.heic',
    { type: 'image/heic' },
  );
  const { container } = render(
    <ListingMediaGallery
      media={[{ id: 'one', kind: 'photo', state: 'ready' }]}
      localFiles={{ one: file }}
      photoCount={1}
      editable
      refreshNeeded={false}
      removalDisabled={false}
      onRemove={vi.fn()}
    />,
  );
  const placeholder = await screen.findByRole('img', {
    name: 'HEIC, превью после обработки',
  });
  expect(container.querySelectorAll('img')).toHaveLength(1);
  const photo = serverPhoto();
  expectPhotoSource('/api/v1/media/one/small');
  await act(async () => {
    fireEvent.load(photo);
  });
  expect(placeholder.isConnected).toBe(false);
  expect(photo.hasAttribute('data-loading')).toBe(false);
});

test('reports the pending turn without a local image, then clears the notice once the photo is ready', () => {
  const view = (state: string, angle: number) => (
    <ListingMediaGallery
      media={[{ id: 'one', kind: 'photo', state, rotation: angle }]}
      photoCount={1}
      editable
      removalDisabled={false}
      refreshNeeded={false}
      onRotate={vi.fn()}
      onRemove={vi.fn()}
    />
  );
  const { rerender } = render(view('queued', 0));
  expect(screen.queryByText(/Поворот принят/)).toBeNull();
  rerender(view('processing', 90));
  expect(screen.getByText('Поворот принят · 90°')).toBeTruthy();
  rerender(view('ready', 90));
  expect(screen.queryByText(/Поворот принят/)).toBeNull();
});

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s re-enables photo pickers after uploading and deleting from a full gallery',
  (layout) => {
    const view = (disabled: boolean, count: number) => (
      <ListingMediaGallery
        photoLayout={layout}
        media={[{ id: 'one', kind: 'photo', state: 'processing' }]}
        photoCount={count}
        editable
        removalDisabled={disabled}
        refreshNeeded={false}
        onRotate={vi.fn()}
        onRemove={vi.fn()}
        onAddPhotos={vi.fn()}
      />
    );
    const { rerender } = render(view(true, 20));
    const check = (disabled: boolean) => {
      for (const label of [
        'Добавить фотографию',
        'Снять фото',
        'Выбрать файлы на устройстве',
      ]) {
        expect(screen.getByLabelText<HTMLInputElement>(label).disabled).toBe(
          disabled,
        );
      }
      expect(screen.getByText('Из галереи')).toBeTruthy();
    };
    check(true);
    rerender(view(false, 20));
    check(false);
    rerender(view(false, 21));
    check(true);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Удалить фото' })
        .disabled,
    ).toBe(false);
    rerender(view(false, 20));
    check(false);
  },
);

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s keeps uploads, rotation and removal available while ordering and changing kind are locked',
  (photoLayout) => {
    const media = ['one', 'two'].map((id) => ({
      id,
      kind: 'photo',
      state: 'ready',
    }));
    const onRotate = vi.fn();
    const onRemove = vi.fn();
    render(
      <ListingMediaGallery
        media={media}
        photoCount={2}
        photoLayout={photoLayout}
        refreshNeeded={false}
        editable
        removalDisabled
        photoActionsDisabled={false}
        onRotate={onRotate}
        onRemove={onRemove}
        onAddPhotos={vi.fn()}
        onAddFloorPlan={vi.fn()}
        onOrder={vi.fn()}
        onChangeKind={vi.fn()}
      />,
    );
    expect(
      screen.getByLabelText<HTMLInputElement>('Добавить фотографию').disabled,
    ).toBe(false);
    for (const name of [
      'Снять фото',
      'Выбрать файлы на устройстве',
      'Добавить планировку',
    ]) {
      expect(
        screen.getByLabelText<HTMLInputElement>(name, { selector: 'input' })
          .disabled,
      ).toBe(false);
    }
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Сделать обложкой',
      }).disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', {
        name: 'Позиция — Фотография 2',
      }).disabled,
    ).toBe(true);
    expect(
      screen
        .getAllByRole<HTMLButtonElement>('button', {
          name: 'Отметить как планировку',
        })
        .every((b) => b.disabled),
    ).toBe(true);
    const actions = within(
      screen.getByRole('group', { name: 'Действия — Фотография 2' }),
    );
    fireEvent.click(actions.getByRole('button', { name: 'Повернуть влево' }));
    fireEvent.click(actions.getByRole('button', { name: 'Удалить фото' }));
    expect(onRotate).toHaveBeenCalledExactlyOnceWith(media[1], 270);
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(media[1]);
  },
);

test('counts ready, pending and failed photos independently of plans and names the exact removal', () => {
  const onRemove = vi.fn();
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
      onRemove={onRemove}
    />,
  );
  expect(screen.getByText('4 из 21')).toBeTruthy();
  expect(screen.getByText('Планировок: 1.')).toBeTruthy();
  const summary = screen.getByText(/Готовые фото: 1/).textContent;
  expect(summary).toContain('Не хватает фото для модерации: 1.');
  expect(summary).toContain('В очереди или обработке: 2');
  expect(summary).toContain('Не обработано фото: 1.');
  fireEvent.click(
    screen.getByRole('button', { name: 'Удалить фото с ошибкой' }),
  );
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(media[2]);
});

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s distinguishes processing and failed files from missing uploads in a 14-photo draft',
  (photoLayout) => {
    const view = (ready: number, state: string) => (
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={Array.from({ length: 14 }, (_, index) => ({
          id: 'image-' + index,
          state: index < ready ? 'ready' : state,
          kind: 'photo',
        }))}
        photoCount={14}
        editable
        refreshNeeded={false}
        removalDisabled={false}
        onRemove={vi.fn()}
      />
    );
    const { rerender } = render(view(0, 'processing'));
    expect(screen.getByText(/В очереди или обработке: 14\./)).toBeTruthy();
    expect(screen.queryByText(/Не хватает фото/)).toBeNull();
    rerender(view(0, 'failed'));
    expect(screen.getByText(/Не обработано фото: 14\./)).toBeTruthy();
    expect(screen.queryByText(/Не хватает фото/)).toBeNull();
    rerender(view(9, 'failed'));
    const summary = screen.getByText(/Готовые фото: 9\./).textContent;
    expect(summary).toContain('Не обработано фото: 5.');
    expect(summary).toContain(
      'Для отправки на модерацию все фото должны быть готовы.',
    );
    expect(summary).not.toMatch(/Не хватает фото|удалите|загрузите/i);
    rerender(view(14, 'ready'));
    expect(screen.queryByText(/Готовые фото:/)).toBeNull();
    expect(screen.getByText('14 из 21')).toBeTruthy();
    expect(screen.queryByText(/Не обработано фото|Не хватает фото/)).toBeNull();
  },
);

test('changes the cover, photo position and rotation before removing the chosen photo', () => {
  const first = { id: 'outside', kind: 'photo', state: 'ready' };
  const second = {
    id: 'living-room',
    kind: 'photo',
    state: 'ready',
    rotation: 90,
  };
  const third = { id: 'kitchen', kind: 'photo', state: 'ready' };
  const onOrder = vi.fn();
  const onRotate = vi.fn();
  const onRemove = vi.fn();
  const gallery = (
    media: ListingFile[],
    previewRotations: Record<string, number> = {},
  ) => (
    <ListingMediaGallery
      media={media}
      photoCount={media.length}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onOrder={onOrder}
      onRotate={onRotate}
      onRemove={onRemove}
      previewRotations={previewRotations}
    />
  );
  const position = (number: number) =>
    screen.getByRole('combobox', { name: `Позиция — Фотография ${number}` });
  const photo = (number: number) => within(position(number).closest('li')!);

  const { rerender } = render(gallery([first, second, third]));
  fireEvent.click(photo(2).getByRole('button', { name: 'Сделать обложкой' }));
  expect(onOrder).toHaveBeenLastCalledWith([second.id, first.id, third.id]);

  rerender(gallery([second, first, third]));
  expect(photo(1).getByText('Обложка')).toBeTruthy();
  fireEvent.change(position(1), { target: { value: '3' } });
  expect(onOrder).toHaveBeenLastCalledWith([first.id, third.id, second.id]);

  rerender(gallery([first, third, second]));
  fireEvent.click(photo(3).getByRole('button', { name: 'Повернуть влево' }));
  expect(onRotate).toHaveBeenLastCalledWith(second, 0);

  rerender(gallery([first, third, second], { [second.id]: 0 }));
  const image = photo(3).getByRole('img', { name: 'Фотография объекта' });
  expect(image.style.transform).toBe('rotate(-90deg)');
  fireEvent.click(photo(3).getByRole('button', { name: 'Повернуть вправо' }));
  expect(onRotate).toHaveBeenLastCalledWith(second, 90);

  fireEvent.click(photo(3).getByRole('button', { name: 'Удалить фото' }));
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(second);
});

test.each(['creation', 'tiles', 'dropzone'] as const)(
  '%s lets the owner set a cover without opening the editing menu',
  (photoLayout) => {
    const onOrder = vi.fn();
    const media: ListingFile[] = [
      { id: 'outside', kind: 'photo', state: 'ready' },
      { id: 'pending', kind: 'photo', state: 'processing' },
      { id: 'kitchen', kind: 'photo', state: 'ready' },
    ];
    const gallery = (locked: boolean) => (
      <ListingMediaGallery
        photoLayout={photoLayout}
        media={media}
        photoCount={3}
        refreshNeeded={false}
        editable
        removalDisabled={locked}
        onOrder={onOrder}
        onRemove={vi.fn()}
      />
    );
    const { container, rerender } = render(gallery(false));
    const cover = () =>
      screen.getByRole('button', { name: 'Сделать обложкой' });
    expect(container.querySelectorAll('[data-drag-handle]')).toHaveLength(2);
    expect(cover().closest('li')?.dataset.pos).toBe('1');
    fireEvent.click(cover());
    expect(onOrder).toHaveBeenCalledExactlyOnceWith(['kitchen', 'outside']);
    rerender(gallery(true));
    expect(container.querySelector('[data-drag-handle]')).toBeNull();
    expect((cover() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cover());
    expect(onOrder).toHaveBeenCalledTimes(1);
  },
);

test('groups recognized scenes and keeps the original publishing order available', () => {
  const media: ListingFile[] = [
    { id: 'outside', kind: 'photo', state: 'ready', scene: 'facade' },
    { id: 'kitchen', kind: 'photo', state: 'ready', scene: 'kitchen' },
    { id: 'balcony', kind: 'photo', state: 'ready', scene: 'balcony' },
    { id: 'unknown', kind: 'photo', state: 'ready', scene: null },
    { id: 'floor-plan', kind: 'floor_plan', state: 'ready' },
  ];
  const onChangeKind = vi.fn();
  const onAddPhotos = vi.fn();
  const onOrder = vi.fn();
  render(
    <ListingMediaGallery
      media={media}
      photoCount={4}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onOrder={onOrder}
      onRemove={vi.fn()}
      onChangeKind={onChangeKind}
      onAddPhotos={onAddPhotos}
    />,
  );
  const tiles = () => screen.getByRole('list').querySelectorAll('li[data-pos]');
  const tileWith = (label: string) =>
    within(screen.getByText(label).closest('li')!);

  expect(
    tileWith('Кухня').getByRole('combobox').getAttribute('aria-label'),
  ).toBe('Позиция — Фотография 2');
  expect(tiles()[0]?.textContent).toContain('Кухня');
  expect(screen.getByText('Фасад дома').closest('li')?.dataset.cover).toBe(
    'true',
  );
  expect(
    tileWith('Фасад дома').queryByRole('button', { name: 'Сделать обложкой' }),
  ).toBeNull();
  fireEvent.click(
    tileWith('Балкон').getByRole('button', { name: 'Сделать обложкой' }),
  );
  expect(onOrder).toHaveBeenCalledExactlyOnceWith([
    'balcony',
    'outside',
    'kitchen',
    'unknown',
  ]);
  expect(
    screen.getByRole('list').querySelector('[data-drag-handle]'),
  ).toBeNull();
  expect(
    tileWith('Балкон').getByRole('button', { name: /Увеличить/ }),
  ).toBeTruthy();
  expect(tileWith('Другие фото').getByRole('img')).toBeTruthy();
  fireEvent.click(
    tileWith('Планировка').getByRole('button', {
      name: 'Вернуть в фотографии',
    }),
  );
  expect(onChangeKind).toHaveBeenLastCalledWith(media[4], 'photo');
  fireEvent.click(
    tileWith('Кухня').getByRole('button', { name: 'Отметить как планировку' }),
  );
  expect(onChangeKind).toHaveBeenLastCalledWith(media[1], 'floor_plan');
  const courtyard = new File(['image'], 'двор.webp', { type: 'image/webp' });
  fireEvent.change(screen.getByLabelText('Добавить фото окрестностей'), {
    target: { files: [courtyard] },
  });
  expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith([courtyard]);
  expect(screen.queryByLabelText('Добавить фото кухни')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Порядок показа' }));
  expect(screen.queryByText('Кухня')).toBeNull();
  expect((screen.getAllByRole('combobox')[0] as HTMLSelectElement).value).toBe(
    '1',
  );
  expect(screen.getAllByRole('combobox')[0]?.getAttribute('aria-label')).toBe(
    'Позиция — Фотография 1',
  );
});

test('accepts twenty files together and clears only suggestions supplied by the next result', () => {
  const outside: ListingFile = {
    id: 'outside',
    kind: 'photo',
    state: 'ready',
    scene: 'facade',
  };
  const onAddPhotos = vi.fn();
  const onAddFloorPlan = vi.fn();
  const gallery = (media: ListingFile[]) => (
    <ListingMediaGallery
      media={media}
      photoCount={media.filter(({ kind }) => kind === 'photo').length}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onRemove={vi.fn()}
      onAddPhotos={onAddPhotos}
      onAddFloorPlan={onAddFloorPlan}
    />
  );
  const { rerender } = render(gallery([]));
  const photos = Array.from(
    { length: 20 },
    (_, i) => new File(['image'], `photo-${i}.webp`, { type: 'image/webp' }),
  );
  fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
    target: { files: photos },
  });
  expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith(photos);
  rerender(gallery([outside]));
  const suggestions = () =>
    within(screen.getByRole('region', { name: 'Что ещё показать' }));
  const planSection = within(
    screen.getByRole('region', { name: 'Планировка объекта' }),
  );
  expect(planSection.getByLabelText('Добавить планировку')).toBeTruthy();
  expect(planSection.queryByLabelText('Добавить фотографию')).toBeNull();
  expect(suggestions().queryByLabelText('Добавить планировку')).toBeNull();
  expect(suggestions().getByLabelText('Добавить фото кухни')).toBeTruthy();
  expect(suggestions().getByLabelText('Добавить фото подъезда')).toBeTruthy();
  expect(suggestions().getByLabelText('Добавить фото лифта')).toBeTruthy();
  expect(
    suggestions().queryByLabelText('Добавить фото фасада дома'),
  ).toBeNull();
  rerender(
    gallery([
      outside,
      { id: 'plan', kind: 'floor_plan', state: 'ready' },
      { id: 'kitchen', kind: 'photo', state: 'ready', scene: 'kitchen' },
      {
        id: 'upcoming',
        kind: 'photo',
        state: 'processing',
        sceneStatus: 'pending',
      },
    ]),
  );
  expect(suggestions().queryByLabelText('Добавить планировку')).toBeNull();
  expect(suggestions().queryByLabelText('Добавить фото кухни')).toBeNull();
  expect(suggestions().getByLabelText('Добавить фото балкона')).toBeTruthy();
  rerender(
    gallery([
      outside,
      { id: 'plan', kind: 'floor_plan', state: 'ready' },
      { id: 'kitchen', kind: 'photo', state: 'ready', scene: 'kitchen' },
      { id: 'balcony', kind: 'photo', state: 'ready', scene: 'balcony' },
      { id: 'yard', kind: 'photo', state: 'ready', scene: 'surroundings' },
      ...(
        [
          'room',
          'bathroom',
          'hallway',
          'window_view',
          'entrance',
          'elevator',
        ] as const
      ).map((scene) => ({ id: scene, kind: 'photo', state: 'ready', scene })),
    ]),
  );
  expect(screen.queryByRole('region', { name: 'Что ещё показать' })).toBeNull();
  expect(screen.getByLabelText('Добавить планировку')).toBeTruthy();
});

test('the first oversized batch needs confirmation and explains which photos will upload', () => {
  const onAddPhotos = vi.fn();
  render(
    <ListingMediaGallery
      photoLayout="creation"
      media={[]}
      photoCount={0}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onRemove={vi.fn()}
      onAddPhotos={onAddPhotos}
    />,
  );
  const files = Array.from(
    { length: 22 },
    (_, i) => new File([String(i)], i + '.jpg', { type: 'image/jpeg' }),
  );
  fireEvent.change(screen.getByLabelText('Добавить фотографию'), {
    target: { files },
  });
  expect(screen.getByRole('alert').textContent).toBe(
    'Лимит — 21 фото. Загрузятся только отмеченные фотографии.',
  );
  expect(screen.getByText('Выбрано 21 из 22')).toBeTruthy();
  expect(onAddPhotos).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Добавить выбранные (21)' }),
  );
  expect(onAddPhotos).toHaveBeenCalledExactlyOnceWith(files.slice(0, 21));
});
