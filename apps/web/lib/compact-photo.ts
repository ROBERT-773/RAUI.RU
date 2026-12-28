// Read bounded JPEG metadata before allocating a bitmap on mobile.
export function photoQuality(data: Uint8Array, bytes: number) {
  if (data[0] !== 255 || data[1] !== 216) return;
  for (let i = 2; i + 10 < data.length;) {
    if (data[i] !== 255) return;
    const marker = data[i + 1];
    const length = data[i + 2]! * 256 + data[i + 3]!;
    if (length < 2 || marker === 218 || marker === 217) return;
    if (marker === 192 || marker === 194) {
      if (length < 11 || data[i + 4] !== 8 || data[i + 9] !== 3) return;
      const h = data[i + 5]! * 256 + data[i + 6]!;
      const w = data[i + 7]! * 256 + data[i + 8]!;
      if (!h || !w || w * h > 2_000_000 || Math.max(h, w) > 3000) return;
      // Skip already compact originals. Retain the full pixel dimensions.
      const density = bytes / (w * h);
      return density >= 0.17 ? 0.82 : density >= 0.09 ? 0.85 : undefined;
    }
    i += length + 2;
  }
}

export async function compactPhoto(file: File): Promise<File> {
  if (
    file.type !== 'image/jpeg' ||
    file.size < 48 * 1024 ||
    file.size > 512 * 1024 ||
    typeof createImageBitmap !== 'function'
  )
    return file;
  try {
    const quality = photoQuality(
      new Uint8Array(await file.slice(0, 65536).arrayBuffer()),
      file.size,
    );
    if (!quality) return file;
    const bitmap = await createImageBitmap(file, {
      imageOrientation: 'from-image',
    });
    const canvas = document.createElement('canvas');
    try {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', quality),
      );
      if (
        !blob ||
        blob.type !== 'image/webp' ||
        !blob.size ||
        blob.size > file.size * 0.9
      )
        return file;
      return new File([blob], file.name.replace(/\.jpe?g$/i, '.webp'), {
        type: blob.type,
        lastModified: file.lastModified,
      });
    } finally {
      bitmap.close();
      canvas.width = canvas.height = 0;
    }
  } catch {
    return file;
  }
}
