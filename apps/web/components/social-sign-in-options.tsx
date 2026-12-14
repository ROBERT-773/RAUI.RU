'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { Info, Send } from 'lucide-react';
import { api } from '../lib/client';
import styles from './social-sign-in-options.module.css';

const providers = [
  { id: 'vk', label: 'ВКонтакте', mark: 'VK' },
  { id: 'telegram', label: 'Telegram', mark: null },
  { id: 'google', label: 'Google', mark: 'G' },
  { id: 'max', label: 'MAX', mark: 'MAX' },
] as const;

type SocialProvider = Exclude<(typeof providers)[number]['id'], 'max'>;
const profileAvatar = '/api/v1/auth/social/profile-avatar';

export type SocialProfile = {
  provider: SocialProvider;
  givenName: string | null;
  familyName: string | null;
  displayName: string | null;
  avatarPath: typeof profileAvatar | null;
  linked: boolean;
  suggestedEmail: string | null;
};

function isSocialProvider(value: unknown): value is SocialProvider {
  return value === 'vk' || value === 'telegram' || value === 'google';
}

export function useSocialProfile(
  enabled: boolean,
  viewerId: string | null = null,
) {
  return useSocialProfileState(enabled, viewerId).profile;
}

export function useSocialProfileState(
  enabled: boolean,
  viewerId: string | null = null,
) {
  const [result, setResult] = useState<{
    viewerId: string | null;
    profile: SocialProfile | null;
  }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void api<{ profile: SocialProfile | null }>('v1/auth/social/profile')
      .then(({ profile: next }) => {
        if (active)
          setResult({
            viewerId,
            profile: next && isSocialProvider(next.provider) ? next : null,
          });
      })
      .catch(() => {
        if (active) setResult({ viewerId, profile: null });
      });
    return () => {
      active = false;
    };
  }, [enabled, viewerId]);
  const resolved = result?.viewerId === viewerId;
  return {
    profile: enabled && resolved ? result.profile : null,
    loading: enabled && !resolved,
  };
}

export function linkSocialProfile(expectedUserId: string) {
  return api<{ provider: SocialProvider }>(
    'v1/auth/social/profile/link',
    'POST',
    { expectedUserId },
    { requireSession: true },
  );
}

export function SocialProfilePreview({ profile }: { profile: SocialProfile }) {
  const [imageFailed, setImageFailed] = useState(false);
  const providerName = providers.find(
    ({ id }) => id === profile.provider,
  )?.label;
  const name =
    [profile.givenName, profile.familyName].filter(Boolean).join(' ') ||
    profile.displayName;
  return (
    <div className={styles.profile}>
      {profile.avatarPath === profileAvatar && !imageFailed && (
        <Image
          className={styles.avatar}
          src={profileAvatar}
          alt=""
          width={42}
          height={42}
          unoptimized
          onError={() => setImageFailed(true)}
        />
      )}
      <div>
        {name && <strong>{name}</strong>}
        <span className={styles.status}>
          Профиль {providerName} подтверждён
        </span>
      </div>
    </div>
  );
}

export function SocialProfileLink({
  profile,
  userId,
  agent = false,
}: {
  profile: SocialProfile;
  userId: string;
  agent?: boolean;
}) {
  const [state, setState] = useState<{
    userId: string;
    phase: 'saving' | 'linked' | 'error';
  }>();
  const phase = state?.userId === userId ? state.phase : null;
  const linked = profile.linked || phase === 'linked';
  if (profile.linked && !agent) return null;

  async function connect() {
    setState({ userId, phase: 'saving' });
    try {
      await linkSocialProfile(userId);
      setState({ userId, phase: 'linked' });
    } catch {
      setState({ userId, phase: 'error' });
    }
  }

  return (
    <div className={styles.profileActions}>
      {!linked && (
        <button
          type="button"
          className={styles.button}
          onClick={() => void connect()}
          disabled={phase === 'saving'}
        >
          {phase === 'saving'
            ? 'Привязываем профиль…'
            : 'Привязать к моему аккаунту'}
        </button>
      )}
      {phase === 'error' && (
        <p className={styles.status} role="alert">
          Не удалось привязать профиль. Запустите вход через соцсеть ещё раз.
        </p>
      )}
      {phase === 'linked' && (
        <p className={styles.status} role="status">
          Профиль привязан. Теперь через него можно войти в РАУИ.
        </p>
      )}
      {agent && linked && profile.avatarPath === profileAvatar && (
        <Link
          href="/account?section=card&social=profile-ready#agent-photo"
          className={styles.button}
        >
          Использовать фото профиля
        </Link>
      )}
    </div>
  );
}

export type SocialSignInOptionsProps = {
  busy?: boolean;
};

export default function SocialSignInOptions({
  busy = false,
}: SocialSignInOptionsProps) {
  const heading = useId();
  const [available, setAvailable] = useState<SocialProvider[]>([]);
  const [notice, setNotice] = useState<{ label: string }>();
  useEffect(() => {
    let active = true;
    void api<{ providers: unknown }>('v1/auth/social/capabilities')
      .then(({ providers: configured }) => {
        if (active && Array.isArray(configured)) {
          setAvailable(configured.filter(isSocialProvider));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <section className={styles.section} aria-labelledby={heading}>
      <h2 className={styles.heading} id={heading}>
        Вход через соцсети
      </h2>
      <ul className={styles.grid}>
        {providers.map((provider) => {
          const label = `Войти через ${provider.label}`;
          const enabled =
            !busy &&
            isSocialProvider(provider.id) &&
            available.includes(provider.id);
          const content = (
            <>
              <span
                className={styles.mark}
                data-provider={provider.id}
                aria-hidden="true"
              >
                {provider.mark ?? <Send size={14} strokeWidth={2} />}
              </span>
              <span>
                <span>{provider.label}</span>
                {!enabled && !busy && (
                  <small
                    className={styles.status}
                    id={`${heading}-status-${provider.id}`}
                  >
                    Скоро
                  </small>
                )}
              </span>
            </>
          );
          return (
            <li key={provider.id}>
              {enabled ? (
                <a
                  className={styles.button}
                  aria-label={label}
                  href={`/account/social/${provider.id}/start`}
                >
                  {content}
                </a>
              ) : (
                <button
                  type="button"
                  className={styles.button}
                  aria-label={label}
                  aria-describedby={
                    busy ? undefined : `${heading}-status-${provider.id}`
                  }
                  disabled={busy}
                  onClick={() => setNotice({ label: provider.label })}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className={styles.noticeArea} role="status" aria-atomic="true">
        {notice && (
          <div className={styles.notice}>
            <Info size={17} aria-hidden="true" />
            <span>Вход через {notice.label} скоро будет доступен</span>
          </div>
        )}
      </div>
    </section>
  );
}
