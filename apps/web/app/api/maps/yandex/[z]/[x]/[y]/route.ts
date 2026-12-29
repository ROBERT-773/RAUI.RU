import 'server-only';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const endpoint = 'https://tiles.api-maps.yandex.ru/v1/tiles/';
const requestTimeout = 6000;
const startsPerSecond = 30;
const parallelLimit = 12;
const queueLimit = 90;
const maxTileSize = 1024 * 1024;
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const responseHeaders = {
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

const startedAt: number[] = [];
const queued: (() => void)[] = [];
let inFlight = 0;
let wakeup: ReturnType<typeof setTimeout> | undefined;

function drainQueue() {
  clearTimeout(wakeup);
  wakeup = undefined;

  const now = performance.now();
  while (startedAt[0] !== undefined && now - startedAt[0] >= 1000)
    startedAt.shift();

  while (
    queued.length &&
    inFlight < parallelLimit &&
    startedAt.length < startsPerSecond
  ) {
    queued.shift()!();
  }

  if (queued.length && inFlight < parallelLimit && startedAt[0] !== undefined)
    wakeup = setTimeout(
      drainQueue,
      Math.max(1, startedAt[0] + 1000 - performance.now()),
    );
}

function reserveTileRequest(signal: AbortSignal) {
  if (signal.aborted || queued.length >= queueLimit)
    return Promise.resolve(null);

  return new Promise<(() => void) | null>((resolve) => {
    function cancel() {
      const index = queued.indexOf(start);
      if (index !== -1) queued.splice(index, 1);
      resolve(null);
      drainQueue();
    }

    function start() {
      signal.removeEventListener('abort', cancel);
      inFlight++;
      startedAt.push(performance.now());
      resolve(() => {
        inFlight--;
        drainQueue();
      });
    }

    queued.push(start);
    signal.addEventListener('abort', cancel, { once: true });
    drainQueue();
  });
}

function sameOrigin(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin';
  const referer = request.headers.get('referer');
  if (!referer) return false;
  try {
    const configured = process.env.SITE_URL;
    if (!configured && process.env.DEPLOYMENT_ENV === 'production')
      return false;
    const origin = new URL(configured ?? request.url).origin;
    return new URL(referer).origin === origin;
  } catch {
    return false;
  }
}

type Coordinates = { z: string; x: string; y: string };

function validTile({ z, x, y }: Coordinates) {
  if (!/^\d{1,2}$/.test(z) || !/^\d{1,7}$/.test(x) || !/^\d{1,7}$/.test(y))
    return false;
  const zoom = Number(z);
  const size = 2 ** zoom;
  return zoom <= 20 && Number(x) < size && Number(y) < size;
}

function emptyResponse(status: number) {
  return new Response(null, {
    status,
    headers:
      status === 429
        ? { ...responseHeaders, 'Retry-After': '1' }
        : responseHeaders,
  });
}

type TileFailure =
  | 'http'
  | 'content-type'
  | 'size'
  | 'signature'
  | 'body'
  | 'dns'
  | 'connection'
  | 'tls'
  | 'transport'
  | 'timeout'
  | 'cancelled';

function transportFailure(error: unknown): TileFailure {
  const cause = error instanceof Error ? error.cause : null;
  if (!cause || typeof cause !== 'object' || !('code' in cause))
    return 'transport';
  const code = cause.code;
  if (typeof code !== 'string') return 'transport';
  if (['EAI_AGAIN', 'ENOTFOUND'].includes(code)) return 'dns';
  if (
    [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'UND_ERR_CONNECT_TIMEOUT',
      'UND_ERR_SOCKET',
    ].includes(code)
  )
    return 'connection';
  if (/^(?:ERR_TLS_|CERT_|UNABLE_TO_VERIFY_)/.test(code)) return 'tls';
  return 'transport';
}

export async function GET(
  request: Request,
  { params }: { params: Promise<Coordinates> },
) {
  if (!sameOrigin(request)) return emptyResponse(403);
  const coordinates = await params;
  if (!validTile(coordinates)) return emptyResponse(400);

  const key = process.env.YANDEX_MAPS_TILE_KEY?.trim();
  if (!key) return emptyResponse(404);

  const timeout = AbortSignal.timeout(requestTimeout);
  const signal = AbortSignal.any([request.signal, timeout]);
  const queuedAt = performance.now();
  const release = await reserveTileRequest(signal);
  const started = performance.now();
  const fail = (reason: TileFailure, upstreamStatus?: number) => {
    const status = reason === 'timeout' || reason === 'cancelled' ? 504 : 502;
    // Fixed fields only. Never emit provider URLs, coordinates, headers or errors.
    console.warn(
      JSON.stringify({
        event: 'map-tile-failure',
        reason,
        phase: release ? 'fetch' : 'queue',
        status,
        upstreamStatus,
        queueMs: Math.round(started - queuedAt),
        fetchMs: Math.round(performance.now() - started),
      }),
    );
    return emptyResponse(status);
  };
  const interrupted = (code?: number) =>
    fail(signal.reason === timeout.reason ? 'timeout' : 'cancelled', code);
  if (!release) return signal.aborted ? interrupted() : emptyResponse(429);
  let receivedStatus: number | undefined;

  try {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      z: String(Number(coordinates.z)),
      x: String(Number(coordinates.x)),
      y: String(Number(coordinates.y)),
      l: 'map',
      lang: 'ru_RU',
      projection: 'web_mercator',
      apikey: key,
    }).toString();
    const upstream = await fetch(url, {
      signal,
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'image/png' },
    });
    const mime = upstream.headers.get('content-type')?.split(';')[0]?.trim();
    if (
      !upstream.ok ||
      mime !== 'image/png' ||
      Number(upstream.headers.get('content-length')) > maxTileSize
    ) {
      await upstream.body?.cancel().catch(() => undefined);
      return fail(
        !upstream.ok ? 'http' : mime !== 'image/png' ? 'content-type' : 'size',
        upstream.status,
      );
    }
    receivedStatus = upstream.status;
    const tile = await upstream.arrayBuffer();
    const bytes = new Uint8Array(tile);
    if (
      bytes.length > maxTileSize ||
      !pngSignature.every((value, index) => bytes[index] === value)
    )
      return fail(
        bytes.length > maxTileSize ? 'size' : 'signature',
        upstream.status,
      );

    return new Response(tile, {
      headers: { ...responseHeaders, 'Content-Type': 'image/png' },
    });
  } catch (error) {
    return signal.aborted
      ? interrupted(receivedStatus)
      : fail(
          receivedStatus === undefined ? transportFailure(error) : 'body',
          receivedStatus,
        );
  } finally {
    release();
  }
}
