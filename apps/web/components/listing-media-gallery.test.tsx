import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { ListingFile } from '../lib/listing-photo-order';
import ListingMediaGallery from './listing-media-gallery';

afterEach(() => {
  cleanup();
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
  fireEvent.click(screen.getByRole('checkbox', { name: /second.png/ }));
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
  fireEvent.click(screen.getByRole('button', { name: 'Следующие фотографии' }));
  fireEvent.click(screen.getByLabelText(/photo-19.png/));
  fireEvent.click(
    screen.getByRole('button', { name: 'Предыдущие фотографии' }),
  );
  fireEvent.click(screen.getByLabelText(/photo-2.png/));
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
  expect(screen.getAllByRole('button', { name: /Удалить/ })).toHaveLength(1);
  fireEvent.click(remove);
  expect(confirm).not.toHaveBeenCalled();
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(photo);
});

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
  expect(screen.getByText('Загружено фотографий: 4 из 21.')).toBeTruthy();
  expect(screen.getByText('Планировок: 1.')).toBeTruthy();
  const summary = screen.getByText(/Готовые фото: 1/).textContent;
  expect(summary).toContain('осталось: 4');
  expect(summary).toContain('В очереди или обработке: 2');
  expect(summary).toContain('С ошибкой: 1');
  fireEvent.click(
    screen.getByRole('button', { name: 'Удалить фото с ошибкой' }),
  );
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(media[2]);
});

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
  render(
    <ListingMediaGallery
      media={media}
      photoCount={4}
      refreshNeeded={false}
      editable
      removalDisabled={false}
      onOrder={vi.fn()}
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
  expect(suggestions().getByLabelText('Добавить планировку')).toBeTruthy();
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
