import sharp from 'sharp';
import { BadRequestException } from '@nestjs/common';
import type { ObjectStorage } from './storage';
import type { MediaRow } from './media';
import {
  markOverlay,
  isStampedKey,
  watermarkDirectory,
} from './listing-watermark';

const renditions = [
  ['thumb', 240, 'webp'],
  ['small', 800, 'webp'],
  ['large', 1600, 'webp'],
  ['avif', 1600, 'avif'],
] as const;
type MediaKind = 'photo' | 'floor_plan';
function objectKey(
  id: string,
  name: string,
  format: string,
  stamped: boolean,
  reclassified = false,
) {
  return (
    'processed/' +
    id +
    '/' +
    (stamped ? watermarkDirectory + '/' : '') +
    (reclassified ? 'reclassified/' : '') +
    name +
    '.' +
    format
  );
}
export function variantKeys(
  id: string,
  stamped: boolean,
  reclassified = false,
) {
  return renditions.map(([name, , format]) =>
    objectKey(id, name, format, stamped, reclassified),
  );
}

export function listingVariantKeys(id: string, variants: MediaRow['variants']) {
  const keys = Object.values(variants).map(({ key }) => key);
  if (!keys.some((key) => key.includes('/reclassified/'))) return keys;
  for (const [name, , format] of renditions) {
    for (const stamped of [false, true]) {
      keys.push(objectKey(id, name, format, stamped));
      keys.push(objectKey(id, name, format, stamped, true));
    }
  }
  return keys;
}

// Old feed renditions are branded on public delivery. Replay should keep their ID and original hash.
export function storedVariantKeys(
  id: string,
  kind: MediaKind,
  variants: MediaRow['variants'],
) {
  const stamped =
    kind === 'photo' && isStampedKey(id, variants.small?.key ?? '');
  const stored = new Map<string, MediaRow['variants'][string]>();
  for (const [name, , format] of renditions) {
    const variant = variants[name];
    if (!variant || variant.mime !== 'image/' + format) return undefined;
    if (variant.key === objectKey(id, name, format, stamped)) {
      stored.set(variant.key, variant);
      continue;
    }
    const shared = stored.get(variant.key);
    if (
      !stamped ||
      shared?.mime !== variant.mime ||
      shared.width !== variant.width ||
      shared.height !== variant.height
    )
      return undefined;
  }
  return [...stored.keys()];
}

export async function storeImageVariants(
  storage: ObjectStorage,
  id: string,
  bytes: Buffer,
  kind: MediaKind,
  heartbeat?: () => Promise<void>,
  options?: { reclassified: boolean },
) {
  const variants: MediaRow['variants'] = {};
  const stored = new Map<string, MediaRow['variants'][string]>();
  const stamped = kind === 'photo';
  const input = sharp(bytes, { limitInputPixels: 40_000_000 });
  const metadata = await input.metadata();
  const oriented = metadata.autoOrient;
  for (const [name, width, format] of renditions) {
    await heartbeat?.();
    const outWidth = Math.min(width, oriented.width);
    const rendition = format + ':' + outWidth;
    const shared = stored.get(rendition);
    if (shared) {
      variants[name] = { ...shared };
      continue;
    }
    const image = input
      .clone()
      .rotate()
      .resize({ width, withoutEnlargement: true });
    if (stamped) {
      const outHeight = Math.max(
        1,
        Math.round((oriented.height * outWidth) / oriented.width),
      );
      image.composite([markOverlay(outWidth, outHeight)]);
    }
    const { data, info } = await image
      .toFormat(format, { quality: format === 'avif' ? 55 : 80 })
      .toBuffer({ resolveWithObject: true })
      .catch(() => {
        throw new BadRequestException(
          'Не удалось прочитать пиксели изображения.',
        );
      });
    const key = objectKey(id, name, format, stamped, options?.reclassified),
      mime = 'image/' + format;
    await heartbeat?.();
    await storage.put(key, data, mime);
    variants[name] = { key, width: info.width, height: info.height, mime };
    if (stamped) stored.set(rendition, variants[name]);
  }
  return variants;
}
