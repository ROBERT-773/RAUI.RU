import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { inferImage } from './image-inference';
import type { ImageViolation } from './publication-policy';

export interface VisionProvider {
  review(
    image: Buffer,
  ): Promise<'safe' | 'prohibited' | 'extremism' | 'off_topic'>;
}

// A server-owned test fixture, never a request parameter. No network access.
export class MockVision implements VisionProvider {
  constructor(private readonly flaggedDigest?: string) {}
  async review(image: Buffer) {
    return this.flaggedDigest &&
      createHash('sha256').update(image).digest('hex') === this.flaggedDigest
      ? ('extremism' as const)
      : ('safe' as const);
  }
}
const provider = new MockVision(
  process.env.DEPLOYMENT_ENV === 'local' &&
    process.env.NODE_ENV !== 'production'
    ? process.env.TRUST_MOCK_REJECT_SHA256
    : undefined,
);

export async function unrelatedImage(image: Buffer, filename: string) {
  const metadata = await sharp(image, {
    limitInputPixels: 40_000_000,
  }).metadata();
  const labels = [metadata.xmp, metadata.exif, metadata.iptc].map(
    (buf) => buf?.subarray(0, 65536).toString('utf8') ?? '',
  );
  for (const comment of metadata.comments ?? [])
    labels.push(comment.text.slice(0, 2048));
  // Only high-signal labels, never infer from size or aspect ratio.
  return (
    /(?:imgflip\.com|memegenerator\.net|meme generator|xbox game bar|steam screenshot|watermarked by|stock photo preview|игровой скриншот)/iu.test(
      labels.join(' '),
    ) ||
    /^(?:game[-_ ]?screenshot|screenshot|скриншот|снимок экрана|мем|meme|imgflip|watermarked)(?:[-_ .\d]|$)/iu.test(
      filename,
    )
  );
}

export async function reviewImage(
  bytes: Buffer,
  filename: string,
  vision: VisionProvider = provider,
): Promise<ImageViolation | null> {
  return (await reviewImageDetails(bytes, filename, vision)).violation;
}

export async function reviewImageDetails(
  bytes: Buffer,
  filename: string,
  vision: VisionProvider = provider,
): Promise<{ violation: ImageViolation | null; vehicleConfidence?: number }> {
  try {
    const verdict = await vision.review(bytes);
    if (verdict === 'extremism') return { violation: verdict };
    if (verdict === 'prohibited') return { violation: 'prohibited_image' };
    if (verdict === 'off_topic' || (await unrelatedImage(bytes, filename)))
      return { violation: 'off_topic' };
    if (verdict !== 'safe') throw new Error('Unrecognized image review result');
    return await inferImage(bytes);
  } catch {
    // On inference failure distinguish a damaged file from an unavailable service.
    await sharp(bytes, { limitInputPixels: 40_000_000 })
      .resize(16, 16)
      .raw()
      .toBuffer()
      .catch(() => {
        throw new BadRequestException(
          'Не удалось прочитать пиксели изображения.',
        );
      });
    throw new ServiceUnavailableException(
      'Не удалось проверить фотографию. Повторите загрузку позже.',
    );
  }
}
