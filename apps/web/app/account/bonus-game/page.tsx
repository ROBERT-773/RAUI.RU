import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { BonusGame } from '../../../components/bonus-game/bonus-game';
import { backendFetch } from '../../../lib/backend';

export const metadata: Metadata = {
  title: 'Бонусный Джекпот РАУИ',
  robots: { index: false, follow: false },
};

const signIn = '/account?action=bonus-game';

export default async function Page() {
  const [sessionCookies, incoming] = await Promise.all([cookies(), headers()]);
  const token = sessionCookies.get('raui_session')?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) redirect(signIn);

  const response = await backendFetch('/v1/auth/me', incoming, {
    headers: { cookie: `raui_session=${token}` },
  }).catch(() => null);
  if (response?.status === 401 || response?.status === 204) redirect(signIn);

  const profile: unknown = response?.ok
    ? await response.json().catch(() => null)
    : null;
  if (
    !profile ||
    typeof profile !== 'object' ||
    !('id' in profile) ||
    typeof profile.id !== 'string' ||
    !profile.id
  ) {
    return (
      <main id="content">
        <h1>Бонусный Джекпот РАУИ</h1>
        <p role="alert">
          {response?.status === 403
            ? 'Игра недоступна для этого аккаунта.'
            : 'Не удалось проверить доступ к аккаунту.'}
        </p>
        {response?.status !== 403 && (
          <p>
            <a href="/account/bonus-game">Повторить проверку</a>
          </p>
        )}
        <Link href="/account">Вернуться в кабинет</Link>
      </main>
    );
  }

  const profileName =
    'display_name' in profile && typeof profile.display_name === 'string'
      ? profile.display_name
      : null;
  return (
    <BonusGame key={profile.id} userId={profile.id} profileName={profileName} />
  );
}
