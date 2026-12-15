import { afterEach, expect, test, vi } from 'vitest';
import { listingBatchPending } from './listing-upload-attempt';
import {
  prepareListingFile,
  prepareNextPhoto,
  readListingFile,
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
test('HEIC/HEIF bytes reach the media endpoint without needing a browser decoder', async () => {
  const decoder = vi.fn().mockRejectedValue(new Error('no codec'));
  vi.stubGlobal('createImageBitmap', decoder);
  for (const [name, type, output, mime] of [
    ['flat.HEIC', 'image/heic', 'flat.HEIC', 'image/heic'],
    ['flat.heif', 'image/heif', 'flat.heif', 'image/heif'],
    ['flat.jpg', 'image/jpeg', 'flat.heic', 'image/heic'],
    ['flat', 'application/octet-stream', 'flat.heic', 'image/heic'],
    ['flat.jpg', '', 'flat.heic', 'image/heic'],
  ] as const) {
    const file = new File([heic()], name, { type, lastModified: 123 });
    const result = await prepareListingFile(file);
    expect([result.name, result.type, result.lastModified]).toEqual([
      output,
      mime,
      123,
    ]);
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(
      new Uint8Array(await file.arrayBuffer()),
    );
  }
  expect(decoder).not.toHaveBeenCalled();
});
test('one prefetched photo has the same bytes and cannot survive cancellation or an invalid file', async () => {
  const first = new File([png], 'first.png', { type: 'image/png' });
  const next = new File([png], 'next.png', { type: 'image/png' });
  const pending = prepareNextPhoto(first, next, () => true)!;
  expect(pending.source).toBe(next);
  const ready = await pending.result;
  expect(ready?.file).toBe(next);
  expect(ready?.base64).toBe(await readListingFile(next));
  expect(
    await prepareNextPhoto(first, next, () => false)!.result,
  ).toBeUndefined();
  expect(
    await prepareNextPhoto(first, new File(['bad'], 'bad.png'), () => true)!
      .result,
  ).toBeUndefined();
  expect(prepareNextPhoto(first, undefined, () => true)).toBeUndefined();
  const large = new File(['a'], 'large.png', { type: 'image/png' });
  Object.defineProperty(large, 'size', { value: 5 * 1024 * 1024 });
  expect(prepareNextPhoto(first, large, () => true)).toBeUndefined();
});

test('an unfinished batch is scoped to the current tab and draft', () => {
  listingBatchPending('one', true);
  expect(listingBatchPending('two')).toBe(false);
  expect(listingBatchPending('one')).toBe(true);
  listingBatchPending('one', false);
  expect(listingBatchPending('one')).toBe(false);
});
