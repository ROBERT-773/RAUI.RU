'use client';
import type { AnalyticsAdapter, AnalyticsEvent } from '@raui/types/product';
import { fetchApiRead, isReadOnlyPost } from './api-read-scheduler';
import { listingRequestTimeout, withListingDeadline } from './listing-request';
import { retryAfterMs } from './retry-after';
import {
  guestSessionProbeHeader,
  isBrowserSessionProbe,
} from './session-probe';
export function setCsrf(value: string) {
  sessionStorage.setItem('raui_csrf', value);
}
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
    readonly limitReason?: 'cooldown' | 'hourly' | 'daily' | 'verification',
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export class ListingContentError extends ApiError {
  constructor(
    message: string,
    readonly accountBlocked: boolean,
    readonly rejectedVersion?: number,
  ) {
    super(message, 422);
  }
}
const listingImageMessages = {
  PROHIBITED_IMAGE: 'Фотография нарушает правила портала (запрещенный контент)',
  PERSON_IN_IMAGE:
    'Пожалуйста, загрузите фото без людей. Объявления с людьми на фото отклоняются. Это правило создано для защиты вашей приватности и безопасности.',
  NOT_REAL_ESTATE:
    'Фотография не относится к недвижимости. Загрузите фото квартиры',
};
type ListingImageCode = keyof typeof listingImageMessages;
function isListingImageCode(value: unknown): value is ListingImageCode {
  return (
    typeof value === 'string' && Object.hasOwn(listingImageMessages, value)
  );
}
export class ListingImageError extends ApiError {
  constructor(
    readonly accountBlocked: boolean,
    readonly code: ListingImageCode = 'PROHIBITED_IMAGE',
  ) {
    super(listingImageMessages[code], 422);
  }
}
function retrySeconds(response: Response) {
  const delay = retryAfterMs(response.headers.get('Retry-After'));
  const seconds = delay === undefined ? undefined : Math.ceil(delay / 1000);
  return seconds !== undefined && seconds > 0 && seconds <= 86_400
    ? seconds
    : undefined;
}
function rateLimitError(response: Response) {
  const seconds = retrySeconds(response);
  return new ApiError(
    seconds && seconds <= 3600
      ? `Слишком много запросов. Повторите через ${seconds} сек.`
      : 'Слишком много запросов. Попробуйте позже.',
    429,
    seconds,
  );
}
function smsRateLimitError(
  failure: Record<string, unknown>,
  response: Response,
) {
  const locked = failure.code === 'phone_otp_locked';
  const reason = failure.limitReason;
  const limitReason = locked
    ? 'verification'
    : reason === 'cooldown' || reason === 'hourly' || reason === 'daily'
      ? reason
      : undefined;
  const seconds = retrySeconds(response) ?? failure.retryAfterSeconds;
  return new ApiError(
    locked
      ? 'Слишком много попыток. Новый код можно запросить через 15 минут после блокировки.'
      : 'Слишком много запросов SMS. Повторите запрос позже.',
    429,
    typeof seconds === 'number' &&
      Number.isInteger(seconds) &&
      seconds > 0 &&
      seconds <= (limitReason === 'daily' ? 86_400 : 3600)
      ? seconds
      : undefined,
    limitReason,
  );
}
export class PublicationQuotaError extends ApiError {
  constructor(readonly monthly: boolean) {
    super(
      monthly
        ? 'За календарный месяц можно опубликовать три объявления. Лимит обновится первого числа в 00:00 по Москве.'
        : 'Разрешено одно активное объявление. Чтобы освободить место, приостановите действующее объявление.',
      409,
    );
  }
}

export class ListingDraftLimitError extends ApiError {
  constructor(readonly limit?: number) {
    super(
      'Достигнут лимит черновиков. ' +
        (limit === undefined ? '' : `Можно сохранить до ${limit} объектов. `) +
        'Продолжите или удалите один из черновиков.',
      409,
    );
  }
}
export class ContactPhoneRequiredError extends ApiError {
  constructor(
    readonly listings: { id: string; title: string }[],
    readonly total: number,
  ) {
    super(
      'Чтобы по объявлению можно было позвонить, выберите номер из профиля.',
      409,
    );
  }
}
export class OwnListingComplaintError extends ApiError {
  constructor() {
    super(
      'Это ваше объявление. Жалобу можно подать только на чужое объявление.',
      403,
    );
  }
}
export class ListingContactSelectionChangedError extends ApiError {
  constructor() {
    super(
      'Контакты изменились в другой вкладке. Проверьте номера и подтвердите выбор ещё раз.',
      409,
    );
  }
}
export const feedHostApprovalHint =
  'Домен выгрузки ещё не разрешён. Попросите администратора RAUI разрешить загрузку с этого домена.';
const publicMutations = new Set([
  'v1/analytics/public-events',
  'v1/analytics/apartment-prices',
  'v1/support/tickets/status',
  'v1/auth/register',
  'v1/auth/social/register',
  'v1/auth/login',
  'v1/auth/staff-sign-in/password',
  'v1/auth/staff-sign-in/sms',
  'v1/auth/staff-sign-in/sms/confirm',
  'v1/auth/staff-sign-in/confirm',
  'v1/auth/phone-sign-in',
  'v1/auth/phone-sign-in/confirm',
  'v1/auth/phone-sign-in/register',
  'v1/auth/email-sign-in',
  'v1/auth/email-sign-in/confirm',
  'v1/auth/organization-email-invitations/validate',
  'v1/auth/organization-email-invitations/register',
  'v1/auth/verification/email/confirm',
  'v1/auth/password-reset',
  'v1/auth/password-reset/confirm',
  'v1/auth/password-reset/code',
  'v1/auth/password-reset/code/verify',
  'v1/auth/password-reset/code/confirm',
]);
async function readCsrf(signal?: AbortSignal): Promise<string | undefined> {
  const response = await fetchApiRead('/api/v1/auth/csrf', {
    cache: 'no-store',
    headers: { [guestSessionProbeHeader]: '1' },
    ...(signal && { signal }),
  });
  if (response.status === 204 || response.status === 401) return undefined;
  if (response.status === 429) throw rateLimitError(response);
  if (!response.ok)
    throw new ApiError(
      'Не удалось выполнить запрос. Попробуйте ещё раз.',
      response.status,
    );
  const value: unknown = await response.json();
  if (
    !value ||
    typeof value !== 'object' ||
    !('csrfToken' in value) ||
    typeof value.csrfToken !== 'string' ||
    !value.csrfToken
  )
    throw new Error('Не удалось выполнить запрос. Попробуйте ещё раз.');
  return value.csrfToken;
}
// A single cancelled upload must not abort recovery for other callers. Keep
// the bounded pool separate so unrelated sessions retain their existing policy.
const recovery: Partial<
  Record<'listing' | 'default', Promise<string | undefined>>
> = {};
function recoverCsrf(listing: boolean) {
  const pool = listing ? 'listing' : 'default';
  return (recovery[pool] ??= (
    listing ? withListingDeadline(20_000, undefined, readCsrf) : readCsrf()
  ).finally(() => {
    delete recovery[pool];
  }));
}
type ApiOptions = {
  draftPhoto?: File;
  idempotencyKey?: string;
  requireSession?: boolean;
  signal?: AbortSignal;
};
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  options?: ApiOptions,
): Promise<T> {
  const timeout = listingRequestTimeout(path, method.toUpperCase(), body);
  if (!timeout) return requestApi<T>(path, method, body, options, false);
  return withListingDeadline(timeout, options?.signal, (signal) =>
    requestApi<T>(path, method, body, { ...options, signal }, true),
  );
}
async function requestApi<T>(
  path: string,
  method: string,
  body: unknown,
  options: ApiOptions | undefined,
  listing: boolean,
): Promise<T> {
  let token: string | undefined;
  const normalizedMethod = method.toUpperCase();
  const readOnlyPost = isReadOnlyPost(path, normalizedMethod);
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod) &&
    !readOnlyPost &&
    !publicMutations.has(path)
  ) {
    try {
      token = await recoverCsrf(listing);
      if (listing && options?.signal?.aborted)
        throw new DOMException('Aborted', 'AbortError');
    } catch (error) {
      // A blocked account can still contact support as a guest.
      if (
        path !== 'v1/support/tickets' ||
        !(error instanceof ApiError) ||
        error.status !== 403
      )
        throw error;
    }
  }
  if (options?.requireSession && !token)
    throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
  const sessionProbe = isBrowserSessionProbe(path, method);
  const scheduleRead =
    readOnlyPost ||
    (['GET', 'HEAD'].includes(normalizedMethod) &&
      !path.startsWith('v1/auth/verification/phone/otp'));
  const request = scheduleRead ? fetchApiRead : fetch;
  const binary =
    path === 'v1/media' && normalizedMethod === 'POST' && options?.draftPhoto
      ? options.draftPhoto
      : undefined;
  // Keep the wire format (UTF-8 JSON, LF, original image) in one contiguous
  // buffer. A composite Blob can lose its File segment in WebKit uploads.
  let payload: Uint8Array<ArrayBuffer> | undefined;
  if (binary) {
    const bytes = await binary.arrayBuffer();
    if (options?.signal?.aborted)
      throw new DOMException('Aborted', 'AbortError');
    if (bytes.byteLength === 0 || bytes.byteLength !== binary.size)
      throw new Error('Не удалось прочитать файл.');
    const header = new TextEncoder().encode(
      JSON.stringify({ ...(body as object), base64: undefined }) + '\n',
    );
    payload = new Uint8Array(header.length + bytes.byteLength);
    payload.set(header);
    payload.set(new Uint8Array(bytes), header.length);
  }
  const response = await request('/api/' + path, {
    method,
    ...(options?.signal && { signal: options.signal }),
    ...(readOnlyPost ? { credentials: 'omit' } : {}),
    headers: {
      'Content-Type': payload ? 'application/octet-stream' : 'application/json',
      ...(sessionProbe ? { [guestSessionProbeHeader]: '1' } : {}),
      ...(options?.idempotencyKey
        ? { 'Idempotency-Key': options.idempotencyKey }
        : {}),
      ...(token ? { 'X-CSRF-Token': token } : {}),
    },
    ...(body === undefined ? {} : { body: payload ?? JSON.stringify(body) }),
    cache: 'no-store',
  });
  if (sessionProbe && response.status === 204)
    throw new ApiError('Войдите в аккаунт, чтобы продолжить.', 401);
  if (!response.ok) {
    if (response.status === 428) {
      const body = await response.json().catch(() => null);
      if (body?.code === 'account_documents_required') {
        window.dispatchEvent(new Event('raui-documents-required'));
        throw new ApiError(
          'Для продолжения подтвердите документы аккаунта.',
          428,
        );
      }
    }
    if (response.status === 422) {
      const failure: unknown = await response.json().catch(() => null);
      if (
        /^v1\/listings(?:\/[^/]+(?:\/(?:transitions|active-edit|renew))?)?$/.test(
          path,
        ) &&
        (normalizedMethod === 'POST' || normalizedMethod === 'PATCH') &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        failure.code === 'LISTING_TEXT_INVALID' &&
        'message' in failure &&
        typeof failure.message === 'string' &&
        failure.message.trim() &&
        failure.message.length <= 512
      )
        throw new ApiError(failure.message, 422);
      if (
        /^v1\/media(?:\/active-edit\/[^/]+)?$/.test(path) &&
        normalizedMethod === 'POST' &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        isListingImageCode(failure.code) &&
        'accountBlocked' in failure &&
        typeof failure.accountBlocked === 'boolean'
      )
        throw new ListingImageError(failure.accountBlocked, failure.code);
      if (
        /^v1\/listings\/[^/]+\/(?:transitions|active-edit|renew)$/.test(path) &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        failure.code === 'PROHIBITED_CONTENT' &&
        'message' in failure &&
        typeof failure.message === 'string' &&
        failure.message.trim() &&
        failure.message.length <= 512 &&
        'accountBlocked' in failure &&
        typeof failure.accountBlocked === 'boolean'
      )
        throw new ListingContentError(
          failure.message,
          failure.accountBlocked,
          'status' in failure &&
            failure.status === 'rejected' &&
            'version' in failure &&
            typeof failure.version === 'number' &&
            Number.isSafeInteger(failure.version) &&
            failure.version > 0
            ? failure.version
            : undefined,
        );
    }
    if ([400, 403, 409, 429, 503].includes(response.status)) {
      const failure: unknown = await response.json().catch(() => null);
      if (
        response.status === 400 &&
        /^(?:v1\/listings(?:\/[^/]+(?:\/(?:active-edit|transitions|renew))?)?|v1\/account\/listing-drafts\/[^/]+)$/.test(
          path,
        ) &&
        failure &&
        typeof failure === 'object' &&
        'fields' in failure &&
        Array.isArray(failure.fields) &&
        failure.fields.some(
          (field: unknown) =>
            field &&
            typeof field === 'object' &&
            'path' in field &&
            typeof field.path === 'string' &&
            /^(?:form\.)?terms\.check(?:In|Out)Time$/.test(field.path),
        )
      )
        throw new ApiError(
          'Проверьте время заезда и выезда. Для посуточной аренды укажите время от 00:00 до 23:59 или оставьте поле пустым.',
          400,
        );
      if (
        /^v1\/media(?:\/active-edit\/[^/]+)?$/.test(path) &&
        normalizedMethod === 'POST' &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure
      ) {
        if (
          response.status === 400 &&
          failure.code === 'HEIC_CONVERSION_FAILED'
        )
          throw new ApiError(
            'Не удалось прочитать фото HEIC/HEIF. Выберите другой снимок или сохраните его в JPEG.',
            400,
          );
        if (response.status === 503 && failure.code === 'HEIC_CONVERSION_BUSY')
          throw new ApiError(
            'Обработка HEIC временно занята. Повторите загрузку через минуту.',
            503,
          );
      }
      if (
        response.status === 429 &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        failure.code === 'phone_otp_locked'
      ) {
        throw smsRateLimitError(failure, response);
      }
      if (
        path === 'v1/auth/password-reset/code' ||
        path.startsWith('v1/auth/password-reset/code/')
      ) {
        const code =
          failure && typeof failure === 'object' && 'code' in failure
            ? failure.code
            : null;
        const delay = retryAfterMs(response.headers.get('Retry-After'));
        const seconds =
          delay === undefined ? undefined : Math.ceil(delay / 1000);
        const message =
          code === 'password_recovery_invalid_code'
            ? 'Неверный код.'
            : code === 'password_recovery_expired'
              ? 'Код или подтверждение истекли. Запросите новый код.'
              : code === 'password_recovery_locked'
                ? 'Слишком много попыток. Новый код можно запросить через 15 минут после блокировки.'
                : response.status === 429
                  ? 'Слишком много запросов. Попробуйте позже.'
                  : 'Сервис восстановления временно недоступен. Попробуйте позже.';
        throw new ApiError(
          message,
          response.status,
          seconds && seconds <= 86400 ? seconds : undefined,
        );
      }
      if (
        path === 'v1/support/tickets' &&
        response.status === 403 &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        failure.code === 'OWN_LISTING_COMPLAINT'
      )
        throw new OwnListingComplaintError();
      if (
        response.status === 429 &&
        /^v1\/(?:auth\/(?:verification\/phone(?:\/otp)?|phone-sign-in|staff-sign-in\/sms)|account\/contact-phones\/request)$/.test(
          path,
        ) &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        failure.code === 'phone_otp_rate_limited'
      ) {
        throw smsRateLimitError(failure, response);
      }
      if (
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        typeof failure.code === 'string' &&
        (/^v1\/(?:account\/(?:contact-|inquiries\/)|listings\/[^/]+\/(?:contact-settings|transitions))/.test(
          path,
        ) ||
          (failure.code === 'contact_phone_required' &&
            /^v1\/auth\/verification\/phone(?:\/|$)/.test(path)))
      ) {
        if (
          failure.code === 'contact_phone_required' &&
          response.status === 409
        ) {
          const listings =
            'listings' in failure && Array.isArray(failure.listings)
              ? failure.listings.filter(
                  (row): row is { id: string; title: string } =>
                    row &&
                    typeof row.id === 'string' &&
                    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(
                      row.id,
                    ) &&
                    typeof row.title === 'string',
                )
              : [];
          throw new ContactPhoneRequiredError(
            listings,
            'total' in failure && typeof failure.total === 'number'
              ? failure.total
              : listings.length,
          );
        }
        if (
          failure.code === 'LISTING_CONTACT_SELECTION_CHANGED' &&
          response.status === 409
        )
          throw new ListingContactSelectionChangedError();
        const messages: Record<string, string> = {
          contact_phone_invalid_code:
            'Код недействителен или срок его действия истёк.',
          contact_phone_limit:
            'Можно добавить не более двух дополнительных номеров.',
          contact_phone_exists: 'Этот номер уже добавлен в профиль.',
          contact_phone_primary:
            'Основной номер меняется в разделе подтверждения телефона.',
          LISTING_MESSAGES_DISABLED: 'Автор принимает только звонки.',
          INVALID_LISTING_CONTACT_PHONES:
            'Выберите до двух разных номеров из своего профиля.',
          LISTING_CONTACT_PHONE_REQUIRED:
            'Выберите номер из профиля в контактах объявления.',
          phone_otp_unavailable:
            'Сейчас отправка SMS недоступна. Попробуйте позже.',
        };
        if (Object.hasOwn(messages, failure.code))
          throw new ApiError(messages[failure.code]!, response.status);
      }
      if (
        response.status === 400 &&
        /^v1\/(?:account|organizations\/[^/]+)\/feeds\/link$/.test(path)
      ) {
        const unapproved =
          failure &&
          typeof failure === 'object' &&
          'code' in failure &&
          failure.code === 'feed_host_not_approved';
        throw new ApiError(
          unapproved
            ? feedHostApprovalHint
            : 'Проверьте ссылку HTTPS на XML-файл.',
          response.status,
        );
      }
      if (
        (path.startsWith('v1/auth/verification/phone/otp') ||
          path === 'v1/auth/phone-sign-in' ||
          path === 'v1/auth/email-change' ||
          path === 'v1/auth/email-change/resend' ||
          path === 'v1/auth/email-sign-in') &&
        failure &&
        typeof failure === 'object' &&
        'code' in failure
      ) {
        const safeErrors: Record<string, { status: number; message: string }> =
          {
            registration_email_rate_limited: {
              status: 429,
              message: 'Слишком много писем. Попробуйте позже.',
            },
            phone_otp_invalid: {
              status: 400,
              message: 'Код недействителен или срок его действия истёк.',
            },
            phone_otp_contact_unavailable: {
              status: 409,
              message:
                'Не удалось подтвердить этот телефон. Обратитесь в поддержку.',
            },
            phone_otp_unavailable: {
              status: 503,
              message: 'SMS сейчас недоступно. Повторите запрос позже.',
            },
            email_sign_in_rate_limited: {
              status: 429,
              message: 'Слишком много запросов кода. Попробуйте позже.',
            },
          };
        const safe =
          typeof failure.code === 'string'
            ? safeErrors[failure.code]
            : undefined;
        if (safe && safe.status === response.status) {
          const seconds =
            'retryAfterSeconds' in failure
              ? failure.retryAfterSeconds
              : undefined;
          throw new ApiError(
            safe.message,
            response.status,
            response.status === 429 &&
              typeof seconds === 'number' &&
              Number.isInteger(seconds) &&
              seconds > 0 &&
              seconds <= 3600
              ? seconds
              : undefined,
          );
        }
      }
      if (
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        response.status === 409 &&
        path === 'v1/account/promotion-credits/activate' &&
        typeof failure.code === 'string'
      ) {
        const messages: Record<string, string> = {
          BONUS_LISTING_NOT_PUBLISHED:
            'Продвигать можно только действующее опубликованное объявление.',
          BONUS_PROMOTION_ACTIVE: 'Эта услуга уже действует для объявления.',
          BONUS_BUMP_COOLDOWN:
            'Следующее поднятие доступно через сутки после предыдущего.',
          BONUS_INSUFFICIENT: 'На балансе недостаточно бонусов.',
          BONUS_SHOWCASE_FULL:
            'В витрине региона сейчас нет свободного места. Бонусы сохранены.',
          BONUS_SHOWCASE_PHOTO_REQUIRED:
            'Для витрины добавьте в объявление фотографию и дождитесь её обработки.',
          BONUS_SHOWCASE_REGION_REQUIRED:
            'Для витрины требуется объявление с выбранным регионом.',
        };
        if (Object.hasOwn(messages, failure.code))
          throw new ApiError(messages[failure.code]!, response.status);
      }
      if (
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        response.status === 409 &&
        failure.code === 'LISTING_DRAFT_LIMIT_EXCEEDED'
      ) {
        const limit = 'limit' in failure ? failure.limit : undefined;
        throw new ListingDraftLimitError(
          typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0
            ? limit
            : undefined,
        );
      }
      if (
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        response.status === 409 &&
        (failure.code === 'OWNER_PUBLICATION_QUOTA_EXCEEDED' ||
          failure.code === 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED')
      )
        throw new PublicationQuotaError(
          failure.code === 'OWNER_MONTHLY_PUBLICATION_QUOTA_EXCEEDED',
        );
    }
    if (response.status === 429) throw rateLimitError(response);
    throw new ApiError(
      response.status === 401
        ? 'Войдите в аккаунт, чтобы продолжить.'
        : response.status === 404
          ? 'Объект недоступен.'
          : 'Не удалось выполнить запрос. Попробуйте ещё раз.',
      response.status,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
let analytics: AnalyticsAdapter = { emit: () => {} };
export function configureAnalytics(adapter: AnalyticsAdapter) {
  analytics = adapter;
}
export function track(event: AnalyticsEvent) {
  try {
    analytics.emit(event);
  } catch {
    console.warn('analytics_adapter_failed');
  }
}
export const money = (value: number) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 0,
  }).format(value);
