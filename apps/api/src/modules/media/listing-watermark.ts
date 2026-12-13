import sharp, { type OverlayOptions } from 'sharp';

// Versioned objects cannot be mistaken for an unbranded file during a rolling release.
export const watermarkDirectory = 'raui-v1';
export function isStampedKey(id: string, key: string) {
  return key.startsWith('processed/' + id + '/' + watermarkDirectory + '/');
}

export function markOverlay(width: number, height: number): OverlayOptions {
  const margin = Math.min(
    Math.max(2, Math.round(Math.min(width, height) * 0.018)),
    Math.floor((width - 1) / 3),
    Math.floor((height - 1) / 3),
  );
  const wordWidth = Math.max(
    1,
    Math.min(
      width - 2 * margin,
      Math.floor(((height - 2 * margin) * 85) / 27),
      Math.max(52, Math.min(152, Math.round(width * 0.13))),
    ),
  );
  const wordHeight = Math.max(1, Math.round((wordWidth * 27) / 85));
  // Lowercase “raui.ru” as fixed outlines; no fonts need to be installed in the workers.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wordWidth + margin}" height="${wordHeight + margin}">
    <svg width="${wordWidth}" height="${wordHeight}" viewBox="0 0 85 27">
      <defs><path id="letters" d="M8 19V9m0 5c.5-3.4 2.8-5 6-5 M26 9v10m0-5c0-3-1.8-5-4.8-5s-4.9 2-4.9 5 2 5 4.9 5 4.8-2 4.8-5 M31.4 9v6c0 5.4 8 5.4 8-1V9m0 5v5 M45 10v9 M57 19V9m0 5c.5-3.4 2.8-5 6-5 M68 9v6c0 5.4 8.5 5.4 8.5-1V9m0 5v5 M45 6h.01 M51.3 18.3h.01"/></defs>
      <g xmlns:xlink="http://www.w3.org/1999/xlink" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <use xlink:href="#letters" stroke="#12242d" stroke-opacity=".40" stroke-width="4.6"/>
        <use xlink:href="#letters" stroke="white" stroke-opacity=".60" stroke-width="2.65"/>
      </g>
    </svg></svg>`;
  return { input: Buffer.from(svg), gravity: 'southeast' };
}

export async function brandLegacyRendition(bytes: Buffer, mime: string) {
  // Legacy public renditions already have the correct orientation and size.
  const image = sharp(bytes, { limitInputPixels: 40_000_000 });
  const { width, height } = await image.metadata();
  image.composite([markOverlay(width, height)]);
  // Earlier imports may use JPEG or PNG. Keep the body's format consistent with its HTTP Content-Type.
  if (mime === 'image/png') return image.png().toBuffer();
  if (mime === 'image/jpeg') return image.jpeg({ quality: 80 }).toBuffer();
  if (mime === 'image/avif') return image.avif({ quality: 55 }).toBuffer();
  if (mime === 'image/webp') return image.webp({ quality: 80 }).toBuffer();
  throw new Error('Unsupported legacy image rendition type');
}

// Old objects are read-only. Bound CPU and retained image bytes per API and
// share one render between concurrent requests for the same public rendition.
export class LegacyPhotoCache {
  private readonly cache = new Map<string, Buffer>();
  private readonly rendering = new Map<string, Promise<Buffer>>();
  private used = 0;
  async get(key: string, render: () => Promise<Buffer>): Promise<Buffer> {
    for (;;) {
      const existing = this.cache.get(key);
      if (existing) {
        this.cache.delete(key);
        this.cache.set(key, existing);
        return existing;
      }
      const running = this.rendering.get(key);
      if (running) return running;
      if (this.rendering.size < 2) break;
      await Promise.race(this.rendering.values()).catch(() => {});
    }
    const result = Promise.resolve()
      .then(render)
      .then((bytes) => {
        const budget = 16 * 1024 * 1024;
        if (bytes.length <= budget) {
          while (this.used + bytes.length > budget || this.cache.size >= 128) {
            const oldest = this.cache.keys().next().value;
            if (oldest === undefined) break;
            this.used -= this.cache.get(oldest)!.length;
            this.cache.delete(oldest);
          }
          this.cache.set(key, bytes);
          this.used += bytes.length;
        }
        return bytes;
      })
      .finally(() => this.rendering.delete(key));
    this.rendering.set(key, result);
    return result;
  }
}
