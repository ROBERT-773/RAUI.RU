import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import LocalThumbnail from './listing-upload-thumbnail';

const create = vi.fn((blob: Blob) => 'blob:local-' + blob.type);
const revoke = vi.fn();
beforeEach(() => {
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const heicLabel = 'HEIC, превью после обработки';
// EXIF APP1 with orientation 6. The native decoder must receive the original
// bytes (including this tag), with no intermediate canvas or reduced copy.
const jpeg = Uint8Array.of(
  0xff,
  0xd8,
  0xff,
  0xe1,
  0,
  34,
  69,
  120,
  105,
  102,
  0,
  0,
  73,
  73,
  42,
  0,
  8,
  0,
  0,
  0,
  1,
  0,
  18,
  1,
  3,
  0,
  1,
  0,
  0,
  0,
  6,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0xff,
  0xd9,
);
const heic = (brand = 'heic', compatible = 'mif1') =>
  new Blob([
    Uint8Array.of(0, 0, 0, 20),
    'ftyp' + brand,
    Uint8Array.of(0, 0, 0, 0),
    compatible,
  ]);

test.each([
  ['flat.heic', 'image/heic', 'heic', 'mif1'],
  ['flat.heif', 'image/x-heif', 'mif1', 'heic'],
  ['camera.jpg', 'image/jpeg', 'heix', 'mif1'],
  ['original', '', 'mif1', 'heix'],
])(
  'HEIF signature suppresses native decoding of %s (%s)',
  async (name, type, brand, compatible) => {
    const file = new File([heic(brand, compatible)], name, { type });
    const { container } = render(<LocalThumbnail file={file} />);
    expect(container.querySelector('img')).toBeNull();
    const fallback = await screen.findByRole('img', { name: heicLabel });
    expect(fallback.querySelector('svg')).not.toBeNull();
    expect(fallback.textContent).toContain(heicLabel);
    expect(container.querySelector('img')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  },
);

test.each([
  ['room.jpg', 'image/jpeg'],
  ['room.heic', 'image/heic'],
  ['room', ''],
])(
  'JPEG %s keeps original EXIF bytes and releases its URL',
  async (name, type) => {
    const file = new File([jpeg], name, { type });
    const { container, unmount } = render(<LocalThumbnail file={file} />);
    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    const image = container.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('blob:local-image/jpeg');
    const source = create.mock.calls[0]![0];
    if (type === 'image/jpeg') expect(source).toBe(file);
    expect(new Uint8Array(await source.arrayBuffer())).toEqual(jpeg);
    expect(image.dataset.ready).toBeUndefined();
    fireEvent.load(image);
    expect(image.dataset.ready).toBe('true');
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).not.toContain('HEIC');
    unmount();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:local-image/jpeg');
  },
);

test('switches disjoint local sources safely and replaces undecodable images with an icon', async () => {
  const file = new File([jpeg], 'flat.jpg', { type: 'image/jpeg' });
  const { container, rerender } = render(<LocalThumbnail file={file} />);
  await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('Превью недоступно')).toBeTruthy();
  rerender(
    <LocalThumbnail
      file={new File([heic()], 'flat.jpg', { type: 'image/jpeg' })}
    />,
  );
  await screen.findByRole('img', { name: heicLabel });
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:local-image/jpeg');
  rerender(
    <LocalThumbnail
      file={new File(['<svg/>'], 'fake.jpg', { type: 'image/jpeg' })}
    />,
  );
  await screen.findByText('Превью недоступно');
  expect(create).toHaveBeenCalledOnce();
});

test('a late signature read cannot replace the next file or leak a URL', async () => {
  const file = new File([jpeg], 'slow.jpg');
  const fragment = file.slice(0, 12);
  let release!: (bytes: ArrayBuffer) => void;
  const slow = new Promise<ArrayBuffer>((resolve) => {
    release = resolve;
  });
  vi.spyOn(fragment, 'arrayBuffer').mockReturnValue(slow);
  vi.spyOn(file, 'slice').mockReturnValue(fragment);
  const { rerender } = render(<LocalThumbnail file={file} />);
  rerender(<LocalThumbnail file={new File([heic()], 'current.heic')} />);
  await screen.findByRole('img', { name: heicLabel });
  release(jpeg.buffer);
  await slow;
  expect(screen.getByRole('img', { name: heicLabel })).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
});
