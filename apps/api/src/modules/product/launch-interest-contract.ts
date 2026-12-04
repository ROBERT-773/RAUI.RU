import { z } from 'zod';

export const LAUNCH_CONSENT_VERSION = 'launch-notice-v1';
export const LAUNCH_INTEREST_LIMIT = 30;
export const launchInterestReceipt = { accepted: true } as const;

export const launchInterestInput = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  phone: z
    .string()
    .max(64)
    .transform((value) =>
      value.replace(/[\s()-]/g, '').replace(/^8(\d{10})$/, '+7$1'),
    )
    .pipe(z.string().regex(/^\+(?:7\d{10}|[1-689]\d{7,14})$/)),
  consent: z.literal(true),
});

export async function recordLaunchInterest(
  query: (statement: string, values: string[]) => Promise<unknown>,
  contacts: z.infer<typeof launchInterestInput>,
) {
  await query(
    'INSERT INTO launch_interest(email, phone, consent_version) VALUES ($1, $2, $3) ON CONFLICT (email, phone) DO NOTHING',
    [contacts.email, contacts.phone, LAUNCH_CONSENT_VERSION],
  );
  return launchInterestReceipt;
}
