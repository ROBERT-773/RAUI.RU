import type { Metadata } from 'sharp';

export function unrelatedImageLabels(metadata: Metadata, filename: string) {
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
