import { hash } from '../../common/security';
import { descriptionError } from '@raui/config/listing-text';
import { z } from 'zod';
import { addressSchema } from '../geo/geo';
import { fields } from '../listings/listings';
import { codeSchema } from '../catalog/catalog';
export const feedProvider = z.enum(['yandex', 'avito', 'cian', 'domclick']);
export const feedPhotosSchema = z
  .array(
    z
      .object({
        url: z
          .string()
          .trim()
          .max(4096)
          .url()
          .refine((value) => value.toLowerCase().startsWith('https://')),
        kind: z.enum(['photo', 'floor_plan']),
      })
      .strict(),
  )
  .max(42)
  .refine(
    (items) => items.filter((item) => item.kind === 'photo').length <= 21,
  );
export type FeedPhotoInput = z.infer<typeof feedPhotosSchema>[number];
// Validate a single incoming row before fetching its photos or writing a draft.
// The importer can then quarantine just that row and continue the batch.
const checkedText = z.string().superRefine((value, context) => {
  const message = descriptionError(value);
  if (message) context.addIssue({ code: 'custom', message });
});
export const importItem = z
  .object({
    externalReference: z.string().trim().min(1).max(200),
    title: fields.title.min(3).pipe(checkedText),
    price: fields.price,
    dealType: z.enum(['sale', 'long_rent', 'short_rent']),
    categoryCode: codeSchema,
    description: fields.description.pipe(checkedText).default(''),
    attributes: z
      .record(
        z.string().max(50),
        z.union([z.string().max(2000), z.number(), z.boolean()]),
      )
      .default({}),
    address: addressSchema,
    photos: feedPhotosSchema.optional(),
  })
  .strict();
export const importInput = z
  .object({ items: z.array(z.unknown()).min(1).max(1000) })
  .strict();
export const feedInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    format: z.enum(['json', 'csv', 'xml']),
    scheduleCron: z.string().max(120).optional(),
    mapping: z.record(z.string().max(80), z.string().max(200)).default({}),
    transport: z
      .object({
        kind: z.enum(['manual', 'https']),
        url: z.string().url().optional(),
        provider: feedProvider.optional(),
      })
      .strict(),
  })
  .strict();
export const feedDraftInput = z
  .object({
    ownerId: z.uuid(),
    name: z.string().trim().min(2).max(120).optional(),
    provider: feedProvider,
    url: z.string().trim().url().max(4096),
  })
  .strict();
export const feedLinkInput = z
  .object({
    url: z.string().trim().url().max(4096).optional(),
    draftRevision: z.uuid().optional(),
    provider: feedProvider,
    name: z.string().trim().min(2).max(120).optional(),
  })
  .strict()
  .refine((input) => !input.url || !input.draftRevision);
export const feedConfig = z
  .object({ version: z.number().int().positive(), active: z.boolean() })
  .strict();
// Conservative schedule grammar: hourly/minutely cadence, UTC; unsupported cron is rejected.
export function cadence(cron: string) {
  if (cron === '0 * * * *') return 60;
  if (cron === '0 0 * * *') return 1440;
  const m = /^\*\/([0-9]+) \* \* \* \*$/.exec(cron);
  const n = Number(m?.[1]);
  if (n >= 5 && n <= 60 && 60 % n === 0) return n;
  throw new Error(
    'Use */5, */10, */15, */20, */30, */60 minutes, hourly or daily UTC',
  );
}

export function nextDue(cron: string, now = new Date()) {
  const interval = cadence(cron) * 60000;
  return new Date((Math.floor(now.getTime() / interval) + 1) * interval);
}

export function normalizedFingerprint(value: unknown) {
  const canonical = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canonical)
      : typeof v === 'object' && v !== null
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => [k, canonical(x)]),
          )
        : v;
  return hash(JSON.stringify(canonical(value)));
}
