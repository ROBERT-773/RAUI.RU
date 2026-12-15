// Only the owner workflows wait for these requests before enabling navigation.
// Uploads send a whole image as base64 and need a larger mobile network budget.
const normalWait = 45_000;
const uploadWait = 5 * 60_000;

export function listingRequestTimeout(
  path: string,
  method: string,
  body: unknown,
) {
  switch (method) {
    case 'POST':
      if (!body || typeof body !== 'object') break;
      if (
        /^v1\/media(?:\/active-edit\/[^/?]+)?$/.test(path) &&
        'base64' in body &&
        (!('kind' in body) ||
          body.kind === 'photo' ||
          body.kind === 'floor_plan') &&
        !(
          'mime' in body &&
          typeof body.mime === 'string' &&
          /^video\//i.test(body.mime)
        )
      )
        return uploadWait;
      if (
        (path === 'v1/listings' && 'formDraft' in body) ||
        (/^v1\/listings\/[^/?]+\/transitions$/.test(path) &&
          'status' in body &&
          body.status === 'moderation')
      )
        return normalWait;
      break;
    case 'GET':
      if (
        /^v1\/media\/(?:listing|active-edit)\/[^/?]+$/.test(path) ||
        /^v1\/(?:account\/listing-drafts|properties)\/[^/?]+$/.test(path) ||
        /^v1\/listings\/(?!summary$|personal-stats$)[^/?]+(?:\/(?:history|active-edit|contact-settings))?$/.test(
          path,
        )
      )
        return normalWait;
      break;
    case 'PATCH':
      if (
        /^v1\/(?:listings\/[^/?]+(?:\/active-edit)?|properties\/[^/?]+)$/.test(
          path,
        )
      )
        return normalWait;
      break;
    case 'PUT':
      if (
        /^v1\/account\/listing-drafts\/[^/?]+$/.test(path) ||
        /^v1\/media\/listing\/[^/?]+\/(?:photo-order|file\/[^/?]+\/kind|photo\/[^/?]+\/rotation)$/.test(
          path,
        )
      )
        return normalWait;
      break;
    case 'DELETE':
      if (/^v1\/media\/(?:active-edit\/[^/?]+\/)?[^/?]+$/.test(path))
        return normalWait;
  }
  return undefined;
}

// Race the complete operation, including JSON decoding. A lost response is a
// network failure, not a confirmed rejection: the original attempt key survives.
export async function withListingDeadline<T>(
  ms: number,
  caller: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let cancel!: () => void;
  let timer!: ReturnType<typeof setTimeout>;
  try {
    return await new Promise<T>((resolve, reject) => {
      function stop(reason: unknown) {
        reject(reason);
        controller.abort();
      }
      cancel = () =>
        stop(caller?.reason ?? new DOMException('Aborted', 'AbortError'));
      if (caller?.aborted) return cancel();
      caller?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(
        () =>
          stop(
            new TypeError(
              'Сервер не ответил вовремя. Проверьте соединение и повторите попытку.',
            ),
          ),
        ms,
      );
      run(controller.signal).then(resolve, reject);
    });
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener('abort', cancel);
  }
}
