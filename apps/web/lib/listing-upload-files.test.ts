import { afterEach, expect, test, vi } from 'vitest';
import { listingBatchPending } from './listing-upload-attempt';
import {
  prepareListingFile,
  InvalidListingFile,
  listingUploadSelection,
} from './listing-upload-files';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});
const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
);
test.each([
  ['hall', ''],
  ['hall.heic', 'image/heic'],
  ['hall.png', 'application/octet-stream'],
  ['hall.jpg', 'image/png'],
  ['hall.heif', 'image/x-heif'],
])(
  'recovers the image metadata for %s / %s from the actual header',
  async (name, type) => {
    const file = new File([png], name, { type, lastModified: 100 });
    const ready = await prepareListingFile(file);
    expect([ready.name, ready.type, ready.lastModified, ready.size]).toEqual([
      'hall.png',
      'image/png',
      100,
      png.byteLength,
    ]);
    expect(await ready.arrayBuffer()).toEqual(await file.arrayBuffer());
  },
);
test('a gallery cannot turn an arbitrary file into a photograph by renaming it', async () => {
  for (const file of [
    new File(['hello'], 'room.jpg'),
    new File(['hello'], 'room.heic', { type: 'image/heic' }),
    new File([png], 'room.png', { type: 'text/plain' }),
    new File([png], 'dir/room.png', { type: 'image/png' }),
    new File([], 'room.png', { type: 'image/png' }),
  ])
    await expect(prepareListingFile(file)).rejects.toBeInstanceOf(
      InvalidListingFile,
    );
});
test('photo preparation preserves original order and reports invalid items separately', () => {
  const files = [
    new File(['a'], 'one.png', { type: 'image/png' }),
    new File([], 'empty.jpg'),
    new File(['b'], 'three.jpg', { type: 'image/jpeg' }),
  ];
  const selection = listingUploadSelection(files);
  expect(selection.map((s) => [s.position, s.phase])).toEqual([
    [1, 'waiting'],
    [2, 'invalid'],
    [3, 'waiting'],
  ]);
  expect(new Set(selection.map((s) => s.key)).size).toBe(3);
});

const heic = () =>
  new File(
    [Uint8Array.of(0, 0, 0, 20), 'ftypheic', Uint8Array.of(0, 0, 0, 0), 'mif1'],
    'flat.HEIC',
    { type: 'image/heic', lastModified: 123 },
  );
test('HEIC goes through a native decoder, orientation and JPEG encoding, releasing the bitmap', async () => {
  const source = { width: 1920, height: 1080, close: vi.fn() };
  const decoder = vi.fn().mockResolvedValue(source);
  vi.stubGlobal('createImageBitmap', decoder);
  const drawImage = vi.fn();
  const context = {
    canvas: { width: 1920, height: 1080 },
    drawImage,
    fillRect: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    resetTransform: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    (callback, type) => callback(new Blob(['encoded'], { type: type! })),
  );
  const file = heic();
  const photo = await prepareListingFile(file);
  expect(decoder).toHaveBeenCalledWith(file, {
    imageOrientation: 'from-image',
  });
  expect(drawImage).toHaveBeenCalledTimes(1);
  expect([photo.name, photo.type, photo.lastModified]).toEqual([
    'flat.jpg',
    'image/jpeg',
    123,
  ]);
  expect(source.close).toHaveBeenCalledTimes(1);
});
test('unreadable HEIC gives an actionable per-file message', async () => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn().mockRejectedValue(new Error('codec')),
  );
  vi.stubGlobal(
    'Image',
    class {
      decode() {
        return Promise.reject(new Error('no codec'));
      }
    },
  );
  await expect(prepareListingFile(heic())).rejects.toThrow(/HEIC.*JPEG/);
  // A share sheet can relabel a HEIF container without transcoding it.
  for (const type of ['image/jpeg', 'image/x-heic', '']) {
    const relabelled = new File([heic()], 'flat.jpg', { type });
    await expect(prepareListingFile(relabelled)).rejects.toThrow(/HEIC.*JPEG/);
  }
});
test('an unfinished batch is scoped to the current tab and draft', () => {
  listingBatchPending('one', true);
  expect(listingBatchPending('two')).toBe(false);
  expect(listingBatchPending('one')).toBe(true);
  listingBatchPending('one', false);
  expect(listingBatchPending('one')).toBe(false);
});
