import { NextResponse, type NextRequest } from 'next/server';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PreviewStore, Denied } from '../../../components/admin-demo/store';
import { previewOrigin } from '../../../components/admin-demo/local';
import type { Command } from '../../../components/admin-demo/model';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
const fail = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status, headers });
const cookie = 'raui_admin_demo';
const assets = join(process.cwd(), 'components/admin-demo/assets');
const archive = join(process.cwd(), '.cache/admin-album');
let store: PreviewStore | undefined;
async function respond(request: NextRequest) {
  const origin = previewOrigin(request.headers.get('host'));
  if (!origin) return fail('Раздел недоступен.', 404);
  if (
    request.method === 'POST' &&
    (request.headers.get('origin') !== origin ||
      request.headers.get('content-type') !== 'application/json')
  )
    return fail('Запрос отклонён.', 403);
  store ??= new PreviewStore(
    process.env.RAUI_ADMIN_DEMO_KEY!,
    origin,
    Array.from(
      { length: 18 },
      (_, i) => 'extra' + String(i + 1).padStart(2, '0') + '.webp',
    ).every((file) => existsSync(join(archive, file))),
  );
  const key = request.cookies.get(cookie)?.value ?? '';
  try {
    if (request.method === 'GET') {
      const photo = request.nextUrl.searchParams.get('photo');
      if (photo) {
        const asset = store.photo(key, photo);
        const bytes = await readFile(
          join(asset.startsWith('extra') ? archive : assets, asset + '.webp'),
        );
        return new NextResponse(new Uint8Array(bytes), {
          headers: { ...headers, 'Content-Type': 'image/webp' },
        });
      }
      return NextResponse.json({ view: store.view(key) }, { headers });
    }
    if (Number(request.headers.get('content-length')) > 20000)
      return fail('Запрос слишком велик.', 413);
    const input = (await request.json().catch(() => null)) as Command | null;
    if (!input || typeof input.op !== 'string')
      return fail('Проверьте данные.', 400);
    if (
      input.op === 'login' ||
      input.op === 'accept' ||
      input.op === 'logout'
    ) {
      const next =
        input.op === 'login'
          ? store.login(input)
          : input.op === 'accept'
            ? store.accept(input)
            : '';
      store.logout(key);
      const response = NextResponse.json(
        next ? { view: store.view(next) } : {},
        { headers },
      );
      response.cookies.set(cookie, next, {
        path: '/api/admin-preview',
        sameSite: 'strict',
        httpOnly: true,
        maxAge: next ? 28800 : 0,
      });
      return response;
    }
    return NextResponse.json(store.run(key, input), { headers });
  } catch (e) {
    if (e instanceof Denied) {
      const response = fail(e.message, e.status);
      // Distinct from the owner credential. The launcher checks its own process.
      const instance = process.env.RAUI_ADMIN_DEMO_INSTANCE;
      if (request.method === 'GET' && e.status === 401 && instance) {
        response.headers.set('X-RAUI-Preview-Instance', instance);
      }
      return response;
    }
    return fail('Не удалось выполнить действие на локальном стенде.', 500);
  }
}
export { respond as GET, respond as POST };
