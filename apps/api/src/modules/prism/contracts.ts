import { z } from 'zod';

export const prismTopic = z.enum([
  'search',
  'publish',
  'account',
  'listings',
  'register',
  'support',
  'filters',
  'clients',
  'greeting',
  'thanks',
  'clarify',
  'unknown',
  'browse',
]);

const eventIds = { eventId: z.uuidv4(), sessionId: z.uuidv4() };
export const prismEvent = z.union([
  z.strictObject({
    ...eventIds,
    kind: z.enum(['question', 'quick']),
    topic: prismTopic.optional(),
  }),
  z.strictObject({
    ...eventIds,
    kind: z.enum(['open', 'reopen', 'close', 'support']),
  }),
]);

// A short opinion is enough. Never store a rejected comment, even in a log.
function safeComment(value: string) {
  const text = value.normalize('NFKC').toLowerCase();
  if (!/\p{L}/u.test(text) || /[\p{C}\p{Zl}\p{Zp}@#<>+\\/]/u.test(text))
    return false;
  if ((text.match(/\p{N}/gu)?.length ?? 0) >= 4) return false;
  if (
    /(?:https?|www|mailto|tel|tg|wa)\s*[:.]/iu.test(text) ||
    /[\p{L}\p{N}][.。｡][\p{L}\p{N}]/u.test(text)
  )
    return false;
  if (
    /парол|password|passcode|(?:^|[^\p{L}])(?:код|пин|смс|otp|pin|sms|токен|token|code)/u.test(
      text,
    )
  )
    return false;
  return !/[a-z0-9_-]{20,}/i.test(text);
}

export const prismFeedback = z.strictObject({
  answerId: z.uuidv4(),
  helpful: z.boolean(),
  topic: prismTopic,
  comment: z
    .string()
    .max(200)
    .trim()
    .min(1)
    .refine(safeComment, 'Уберите контакты, ссылки и коды.')
    .optional(),
});
export const prismConfig = z.strictObject({ enabled: z.boolean() });
const count = z.int().nonnegative();
export const prismSummary = z.strictObject({
  rolloutLocked: z.literal(true).optional(),
  enabled: z.boolean(),
  sessions: count,
  helpful: count,
  unhelpful: count,
  supportSessions: count,
  topics: z.array(z.strictObject({ topic: prismTopic, count })),
  events: z.strictObject({
    open: count,
    reopen: count,
    close: count,
    question: count,
    quick: count,
    support: count,
  }),
  comments: z
    .array(
      z.strictObject({
        comment: z.string().max(200),
        topic: prismTopic,
        helpful: z.boolean(),
      }),
    )
    .max(20),
});
export const prismReceipt = z.strictObject({ accepted: z.boolean() });
