import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { z } from 'zod';
import { uuid } from '../../common/security';
import { uploadSchema, validateImage } from '../media/media';

const certificateMediaType = z.enum(['image/webp', 'application/pdf']);
export const certificateDocument = z.strictObject({
  id: uuid,
  published: z.boolean(),
  mediaType: certificateMediaType,
  title: z.string().max(80).nullable(),
});
export type CertificateDocument = z.infer<typeof certificateDocument>;
export const professionalCertificateVisibility = z.strictObject({
  published: z.boolean(),
});
export const professionalCertificateInput = uploadSchema
  .pick({ base64: true })
  .extend({
    filename: z
      .string()
      .regex(/^[^/\\\p{Cc}]{1,200}\.(jpg|jpeg|png|webp|pdf)$/iu),
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
    title: z
      .string()
      .trim()
      .max(80)
      .refine((value) => !/\p{Cc}/u.test(value))
      .optional(),
  })
  .strict();

function pdfHasStructure(bytes: Buffer) {
  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.toString('latin1', 0, 10)))
    return false;
  const endOffset = Math.max(0, bytes.length - 1024);
  const end = bytes.toString('latin1', endOffset);
  const trailer = /[\r\n]startxref\s+(\d{1,8})\s+%%EOF[\t\n\f\r ]*$/.exec(end);
  if (!trailer) return false;
  const start = Number(trailer[1]);
  const footer = endOffset + trailer.index;
  if (start < 9 || start >= footer) return false;
  const xref = bytes.toString('latin1', start, Math.min(footer, start + 4096));
  if (/^xref\s+\d+\s+\d+[\r\n]/.test(xref)) return true;
  const stream = /\bstream[\r\n]/.exec(xref);
  if (!stream) return false;
  const streamHeader = xref.slice(0, stream.index);
  return (
    /^\d+\s+\d+\s+obj\s*<</.test(streamHeader) &&
    /\/Type\s*\/XRef\b/.test(streamHeader)
  );
}

export async function prepareProfessionalCertificate(
  input: z.infer<typeof professionalCertificateInput>,
): Promise<{ bytes: Buffer; mediaType: CertificateDocument['mediaType'] }> {
  const original = Buffer.from(input.base64, 'base64');
  if (input.mime === 'application/pdf') {
    if (original.length > 10 * 1024 * 1024)
      throw new BadRequestException('PDF должен быть не больше 10 МБ.');
    if (!/\.pdf$/i.test(input.filename) || !pdfHasStructure(original))
      throw new BadRequestException('Не удалось прочитать PDF.');
    return { bytes: original, mediaType: 'application/pdf' };
  }
  await validateImage(original, input.mime, input.filename);
  const bytes = await sharp(original, { limitInputPixels: 40_000_000 })
    .autoOrient()
    .resize({
      width: 1600,
      height: 1600,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp()
    .toBuffer()
    .catch(() => {
      throw new BadRequestException('Не удалось прочитать изображение.');
    });
  if (bytes.length > 2097152)
    throw new BadRequestException('Уменьшите размер изображения.');
  return { bytes, mediaType: 'image/webp' };
}
