import type { UploadFile } from '../components/listing-upload-progress';

const extensions = new Map([
  ['image/jpeg', /^.+\.jpe?g$/i],
  ['image/png', /^.+\.png$/i],
  ['image/webp', /^.+\.webp$/i],
]);
const unsupported =
  'Нужен JPEG, PNG, WebP или HEIC/HEIF. Выберите другой снимок.';
const unknownType = (file: File) =>
  !file.type || file.type === 'application/octet-stream';

export class InvalidListingFile extends Error {}

export function selectionIssue(file: File) {
  if (!file.size || file.size > 10 * 1024 * 1024)
    return 'Файл пуст или превышает 10 МБ.';
  if (file.name.length > 200 || /[/\\\p{Cc}]/u.test(file.name))
    return 'Укажите имя до 200 символов без специальных знаков.';
  // iOS pickers can report a vendor-specific image MIME. This is only a
  // preflight; unknown image formats must still pass the binary checks below.
  if (!unknownType(file) && !file.type.startsWith('image/')) return unsupported;
}

export function listingUploadSelection(files: File[]): UploadFile[] {
  return files.map((file, index) => {
    const message = selectionIssue(file);
    const item = { key: crypto.randomUUID(), position: index + 1, file };
    return message
      ? { ...item, phase: 'invalid', message }
      : { ...item, phase: 'waiting' };
  });
}

// Use the container, not the extension, to decide whether to send HEIF.
// A camera can also return a JPEG with the original .heic filename.
export async function isHeif(file: File) {
  if (file.size < 16) return false;
  const header = new DataView(await file.slice(0, 64).arrayBuffer());
  if (header.byteLength < 16 || header.getUint32(4) !== 0x66747970)
    return false;
  const length = header.getUint32(0);
  if (length < 16 || length > file.size) return false;
  for (let at = 8; at + 4 <= Math.min(length, header.byteLength); at += 4) {
    if (at === 12) continue;
    const brand = header.getUint32(at);
    if (brand === 0x68656963 || brand === 0x68656978) return true; // heic, heix
    if (at === 8 && brand !== 0x6d696631) return false; // mif1
  }
  return false;
}

export async function prepareListingFile(file: File): Promise<File> {
  const issue = selectionIssue(file);
  if (issue) throw new InvalidListingFile(issue);
  // A share sheet may rewrite both MIME and extension to JPEG without
  // transcoding the bytes. Check the container even for a matching pair.
  const heifSource = await isHeif(file);
  if (!heifSource && extensions.get(file.type)?.test(file.name)) return file;
  // A phone may have no HEVC decoder. Keep the original bytes intact for
  // the authenticated media endpoint and do not depend on a canvas decode.
  if (heifSource) {
    const stem = file.name.replace(/\.[^.]*$/, '').slice(0, 190) || 'photo';
    const name = /\.(heic|heif)$/i.test(file.name) ? file.name : stem + '.heic';
    const type = /\.heif$/i.test(name) ? 'image/heif' : 'image/heic';
    return name === file.name && type === file.type
      ? file
      : new File([file], name, { type, lastModified: file.lastModified });
  }
  const { validateListingImage } = await import('./listing-image-edit');
  // With missing or stale metadata, infer the type from the file header.
  const source = new File([file], file.name, {
    lastModified: file.lastModified,
  });
  try {
    const type = await validateListingImage(source);
    const stem = file.name.replace(/\.[^.]*$/, '').slice(0, 190) || 'photo';
    const name = extensions.get(type)?.test(file.name)
      ? file.name
      : stem + '.' + (type === 'image/jpeg' ? 'jpg' : type.slice(6));
    return new File([file], name, { type, lastModified: file.lastModified });
  } catch (cause) {
    throw new InvalidListingFile(unsupported, { cause });
  }
}

export function readListingFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () =>
      reject(new Error('Не удалось прочитать файл.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]!);
    reader.readAsDataURL(file);
  });
}

function smallPhoto({ kind, file }: { kind: string; file: File }) {
  return (
    kind === 'photo' && file.type === 'image/jpeg' && file.size <= 512 * 1024
  );
}

export async function runListingUploads<
  T extends { kind: 'photo' | 'floor_plan'; file: File },
  R extends { outcome: string } | undefined,
>(pending: readonly T[], send: (item: T) => Promise<R>) {
  const first = listingUploadWave(pending);
  if (first.length !== 4) return Promise.all(first.map(send));
  // Only extend the contiguous small-photo prefix. Drain outstanding
  // requests after a failure, preserving each receipt in selection order.
  const boundary = pending.findIndex((item) => !smallPhoto(item));
  const items = pending.slice(0, boundary === -1 ? pending.length : boundary);
  const results: R[] = [];
  let next = 0;
  let stopped = false;
  await Promise.all(
    first.map(async () => {
      while (!stopped && next < items.length) {
        const index = next++;
        const result = await send(items[index]!);
        results[index] = result;
        if (result?.outcome !== 'accepted') stopped = true;
      }
    }),
  );
  return results;
}

export function listingUploadWave<
  T extends { kind: 'photo' | 'floor_plan'; file: File },
>(pending: readonly T[]) {
  const [first, next] = pending;
  if (!first) return [];
  // Keep short queues conservative. Widen only for small JPEGs
  // in long batches, with a tighter byte budget than the regular pair.
  if (pending.length >= 6) {
    const group = pending.slice(0, 4);
    if (group.every(smallPhoto)) return group;
  }
  // Limit simultaneous encoding and transmission on memory-constrained phones.
  return first.kind === 'photo' &&
    next?.kind === 'photo' &&
    first.file.size + next.file.size <= 8 * 1024 * 1024
    ? [first, next]
    : [first];
}
