import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '../../../../../lib/backend';
import {
  lookupNominatimBuildings,
  publicBuildingQuery,
} from '../../../../../lib/nominatim';

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function POST(request: NextRequest) {
  if (
    request.headers.get('origin') !==
    (process.env.WEB_ORIGIN ?? request.nextUrl.origin)
  )
    return json({}, 403);
  if (!request.cookies.has('raui_session')) return json({}, 401);
  const size = Number(request.headers.get('content-length'));
  if (!Number.isInteger(size) || size < 1 || size > 1024) return json({}, 400);
  const input: unknown = await request.json().catch(() => undefined);
  const query =
    input && typeof input === 'object' && 'q' in input
      ? publicBuildingQuery(input.q)
      : undefined;
  if (!query) return json({ candidates: [], status: 'invalid' });

  try {
    const cookie = request.headers.get('cookie') ?? '';
    const session = await backendFetch('/v1/auth/me', request.headers, {
      headers: { cookie },
    });
    if (session.status === 401 || session.status === 403)
      return json({}, session.status);
    if (!session.ok) return json({ candidates: [], status: 'unavailable' });
    const response = await backendFetch('/v1/regions', request.headers);
    if (!response.ok) return json({ candidates: [], status: 'unavailable' });
    const regions = (await response.json()).items as {
      code: string;
      name: string;
    }[];
    return json(await lookupNominatimBuildings(query, regions));
  } catch {
    return json({ candidates: [], status: 'unavailable' });
  }
}
