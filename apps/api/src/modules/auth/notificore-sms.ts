import type { PhoneOtpMessage } from './phone-otp-delivery';

const smsBase = 'https://api.notificore.ru/rest/sms';
const requestTimeoutMs = 5_000;
const responseLimitBytes = 4_096;

export type NotificoreSmsConfig = { apiKey: string; sender: string };
export type NotificoreSmsRejection =
  'invalid_number' | 'insufficient_balance' | 'temporarily_unavailable';
export type NotificoreSmsFailureCause =
  'timeout' | 'network' | 'provider_error' | 'unexpected_reply';
export type NotificoreSmsOutcome =
  | { kind: 'accepted' }
  | { kind: 'rejected'; reason: NotificoreSmsRejection }
  | { kind: 'retry'; cause: NotificoreSmsFailureCause };
export type NotificoreSmsLookup =
  | { kind: 'found' }
  | { kind: 'not_found' }
  | { kind: 'uncertain'; cause: NotificoreSmsFailureCause };

// Documented configuration and input errors; server/queue ambiguity is separate.
const definitiveErrors = new Set([
  1, 2, 3, 4, 6, 7, 9, 10, 12, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34,
  35, 36,
]);

export function notificoreReference(challengeId: string): string {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(challengeId))
    throw new TypeError('Invalid OTP challenge identifier');
  return challengeId.replaceAll('-', '').toLowerCase();
}

type ProviderReply = {
  status: number;
  ok: boolean;
  data: Record<string, unknown> | null;
};
type ProviderExchange = ProviderReply | { cause: NotificoreSmsFailureCause };

async function readReply(response: Response, signal: AbortSignal) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const cancel = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) {
      cancel();
      return null;
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (
      let chunk = await reader.read();
      !chunk.done;
      chunk = await reader.read()
    ) {
      bytes += chunk.value.byteLength;
      if (bytes > responseLimitBytes) {
        cancel();
        return null;
      }
      chunks.push(chunk.value);
    }
    try {
      const parsed: unknown = JSON.parse(
        Buffer.concat(chunks).toString('utf8'),
      );
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

async function requestNotificore(
  path: string,
  config: NotificoreSmsConfig,
  fetcher: typeof fetch,
  body?: string,
): Promise<ProviderExchange> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ProviderExchange>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ cause: 'timeout' });
    }, requestTimeoutMs);
  });
  const exchange = async (): Promise<ProviderExchange> => {
    const response = await fetcher(smsBase + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        'X-API-KEY': config.apiKey,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body } : {}),
      redirect: 'error',
      signal: controller.signal,
    });
    const { status, ok } = response;
    if (
      !ok &&
      (status < 400 || status === 408 || status === 429 || status >= 500)
    ) {
      void response.body?.cancel().catch(() => undefined);
      return { cause: status < 400 ? 'unexpected_reply' : 'provider_error' };
    }
    return { status, ok, data: await readReply(response, controller.signal) };
  };
  try {
    return await Promise.race([exchange(), timeout]);
  } catch {
    return { cause: controller.signal.aborted ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function providerError(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  return /^\d{1,2}$/.test(String(value)) ? Number(value) : undefined;
}

function hasMessageId(value: unknown): boolean {
  return typeof value === 'string'
    ? /^[1-9]\d*$/.test(value)
    : typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export async function sendNotificoreSms(
  message: PhoneOtpMessage,
  config: NotificoreSmsConfig,
  fetcher: typeof fetch = fetch,
): Promise<NotificoreSmsOutcome> {
  if (!/^\+7\d{10}$/.test(message.destination))
    return { kind: 'rejected', reason: 'invalid_number' };
  if (!/^\d{6}$/.test(message.code) || !config.apiKey || !config.sender)
    return { kind: 'rejected', reason: 'temporarily_unavailable' };
  let reference: string;
  try {
    reference = notificoreReference(message.challengeId);
  } catch {
    return { kind: 'rejected', reason: 'temporarily_unavailable' };
  }

  const body = JSON.stringify({
    destination: 'phone',
    msisdn: message.destination.slice(1),
    originator: config.sender,
    reference,
    body: `Код РАУИ: ${message.code}. Никому не сообщайте код.`,
    // Notificore expresses validity in whole hours. RAUI enforces OTP expiry.
    validity: 1,
  });
  const reply = await requestNotificore('/create', config, fetcher, body);
  if ('cause' in reply) return { kind: 'retry', cause: reply.cause };
  const error = providerError(reply.data?.error);
  if (
    reply.ok &&
    error === 0 &&
    hasMessageId(reply.data?.id) &&
    (reply.data?.reference === undefined || reply.data.reference === reference)
  )
    return { kind: 'accepted' };
  if (error === 21) return { kind: 'rejected', reason: 'invalid_number' };
  if (error === 8) return { kind: 'rejected', reason: 'insufficient_balance' };
  if (
    reply.status === 401 ||
    reply.status === 403 ||
    definitiveErrors.has(error ?? -1)
  )
    return { kind: 'rejected', reason: 'temporarily_unavailable' };
  // A duplicate reference (error 23) also requires lookup before another POST.
  return {
    kind: 'retry',
    cause: error ? 'provider_error' : 'unexpected_reply',
  };
}

export async function checkNotificoreSms(
  reference: string,
  config: NotificoreSmsConfig,
  fetcher: typeof fetch = fetch,
): Promise<NotificoreSmsLookup> {
  if (!/^[\da-f]{32}$/.test(reference) || !config.apiKey)
    return { kind: 'uncertain', cause: 'unexpected_reply' };
  const reply = await requestNotificore(
    '/reference/' + reference,
    config,
    fetcher,
  );
  if ('cause' in reply) return { kind: 'uncertain', cause: reply.cause };
  const error = providerError(reply.data?.error);
  if (
    reply.ok &&
    error === 0 &&
    reply.data?.reference === reference &&
    hasMessageId(reply.data.id)
  )
    return { kind: 'found' };
  if (
    error === 20 &&
    (reply.ok || reply.status === 400 || reply.status === 404)
  )
    return { kind: 'not_found' };
  return {
    kind: 'uncertain',
    cause:
      error || reply.status === 401 || reply.status === 403
        ? 'provider_error'
        : 'unexpected_reply',
  };
}
