import { afterEach, expect, test, vi } from 'vitest';
import { listingBatchPending } from './listing-upload-attempt';
import {
  prepareListingFile,
  listingUploadWave,
  runListingUploads,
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
test('upload waves keep small images in order, isolate plans and limit memory', async () => {
  const photos = Array.from({ length: 6 }, (_, index) => ({
    kind: 'photo' as const,
    file: new File([png], index + '.jpg', { type: 'image/jpeg' }),
    index,
  }));
  expect(listingUploadWave(photos)).toEqual(photos.slice(0, 4));
  expect(listingUploadWave(photos.slice(0, 2))).toEqual(photos.slice(0, 2));
  expect(
    listingUploadWave([photos[0]!, { ...photos[1]!, kind: 'floor_plan' }]),
  ).toEqual([photos[0]]);
  const outcomes = await runListingUploads(photos, async ({ file, index }) => {
    expect(await readListingFile(file)).toBe(
      await readListingFile(photos[0]!.file),
    );
    return { outcome: 'accepted', index };
  });
  expect(outcomes.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5]);
  Object.defineProperty(photos[0]!.file, 'size', { value: 8 * 1024 * 1024 });
  expect(listingUploadWave(photos)).toEqual([photos[0]]);
});
test('a failed upload drains only outstanding slots', async () => {
  const photos = Array.from({ length: 6 }, (_, index) => ({
    kind: 'photo' as const,
    file: new File([png], index + '.jpg', { type: 'image/jpeg' }),
    index,
  }));
  const received = await runListingUploads(photos, async ({ index }) => ({
    index,
    outcome: index === 0 ? 'failed' : 'accepted',
  }));
  expect(received.map((item) => item.index)).toEqual([0, 1, 2, 3]);
});

test('an unfinished batch is scoped to the current tab and draft', () => {
  listingBatchPending('one', true);
  expect(listingBatchPending('two')).toBe(false);
  expect(listingBatchPending('one')).toBe(true);
  listingBatchPending('one', false);
  expect(listingBatchPending('one')).toBe(false);
});
