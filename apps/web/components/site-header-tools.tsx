'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '../lib/client';
import { listingCreationPath } from '../lib/publish-intent';
import {
  mayPublishListing,
  mayPublishForAgency,
} from '../lib/listing-permissions';
import { SessionLogout } from './staff-logout';
import { AccountEntryLink } from './account-entry-link';
import { feedbackIdentityEvent } from '../lib/feedback-draft';
import {
  readRegionPreference,
  subscribeRegion,
  saveRegionPreference,
  regionStorageKey,
  regionPreferenceCookie,
} from '../lib/region-preference';

const shapes = {
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  plus: 'M12 4v16M4 12h16',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 8a8 8 0 0 1 16 0',
  down: 'm7 10 5 5 5-5',
};
function Icon({ name }: { name: keyof typeof shapes }) {
  return (
    <svg
      width="19"
      height="19"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={shapes[name]} />
    </svg>
  );
}

const toolbarGlyphs = {
  search: (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
      strokeLinecap="round"
    >
      <circle cx="10.75" cy="10.75" r="6.25" />
      <path d="m15.4 15.4 4.1 4.1" />
    </g>
  ),
  chat: (
    <path
      fillRule="evenodd"
      d="M6.1 3.8h11.8A3.35 3.35 0 0 1 21.25 7.15v7.4a3.35 3.35 0 0 1-3.35 3.35h-6.8L6.72 21a.84.84 0 0 1-1.32-.68v-2.51a3.36 3.36 0 0 1-2.65-3.26v-7.4A3.35 3.35 0 0 1 6.1 3.8Zm1.54 4.9a.8.8 0 1 0 0 1.6h8.72a.8.8 0 1 0 0-1.6H7.64Zm0 3.47a.8.8 0 1 0 0 1.6h5.72a.8.8 0 1 0 0-1.6H7.64Z"
    />
  ),
  heart: (
    <path d="M12 20.25c-.32 0-.63-.12-.87-.34l-6.5-6.04C.86 10.37 3.3 4.3 8.34 4.3c1.58 0 2.8.7 3.66 1.67.87-.98 2.08-1.67 3.66-1.67 5.05 0 7.48 6.07 3.7 9.57l-6.49 6.04c-.24.22-.55.34-.87.34Z" />
  ),
  bell: (
    <path d="M12 3.05a1.61 1.61 0 0 0-1.58 1.28 6.08 6.08 0 0 0-4.5 5.87v3.18c0 .55-.23 1.08-.63 1.46l-.7.66a1.15 1.15 0 0 0 .79 1.99h13.24a1.15 1.15 0 0 0 .79-1.99l-.7-.66c-.4-.38-.63-.91-.63-1.46V10.2a6.08 6.08 0 0 0-4.5-5.87A1.61 1.61 0 0 0 12 3.05Zm-2.68 16c.23 1.21 1.34 2.11 2.68 2.11s2.45-.9 2.68-2.11H9.32Z" />
  ),
};

function ToolbarIcon({ name }: { name: keyof typeof toolbarGlyphs }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="currentColor"
      width="21"
      height="21"
    >
      {toolbarGlyphs[name]}
    </svg>
  );
}

export const accountTools = [
  { href: '/account?tab=messages', label: 'Сообщения', icon: 'chat' },
  { href: '/account?tab=favorite', label: 'Избранное', icon: 'heart' },
  { href: '/account?tab=notifications', label: 'Уведомления', icon: 'bell' },
] as const;
function Entry({
  href,
  signedIn,
  title,
  className,
  children,
  intent,
}: {
  href: string;
  signedIn: boolean;
  title: string;
  className?: string;
  children: ReactNode;
  intent?: 'publish';
}) {
  const props = { className, title, 'aria-label': title };
  return signedIn ? (
    <Link {...props} href={href}>
      {children}
    </Link>
  ) : (
    <AccountEntryLink {...props} href={href} {...(intent && { intent })}>
      {children}
    </AccountEntryLink>
  );
}

export function HeaderAccountLinks({ signedIn }: { signedIn: boolean }) {
  return accountTools.map(({ href, label }) => (
    <Entry key={href} href={href} signedIn={signedIn} title={label}>
      {label}
    </Entry>
  ));
}

type Region = { code: string; name: string };

export function SiteHeaderTools({
  signedIn,
  regions,
  preferred,
}: {
  signedIn: boolean;
  regions: Region[];
  preferred: string;
}) {
  const router = useRouter();
  const search = useRef<HTMLDialogElement>(null);
  const publishChoice = useRef<HTMLDialogElement>(null);
  const publishTrigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const query = useRef<HTMLInputElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const stored = useSyncExternalStore(
    subscribeRegion,
    readRegionPreference,
    () => null,
  );
  const region = regions.find((item) => item.code === (stored ?? preferred));
  const [menuOpen, setMenuOpen] = useState(false);
  const [profile, setProfile] = useState<{
    role: string;
    registration_approval_state: string;
  } | null>(null);
  useEffect(() => {
    if (!signedIn || !menuOpen) return;
    let active = true;
    api<{ role: string; registration_approval_state: string }>(
      'v1/auth/me',
    ).then(
      (result) => {
        if (active) setProfile(result);
      },
      () => {
        if (active) setProfile(null);
      },
    );
    return () => {
      active = false;
    };
  }, [menuOpen, signedIn]);
  const approved = profile?.registration_approval_state === 'approved';
  const publisher = profile && mayPublishListing(profile.role);
  const [draftRegion, setDraftRegion] = useState(region?.code ?? '');
  const [regionOnly, setRegionOnly] = useState(false);
  useEffect(() => {
    if (
      document.cookie
        .split('; ')
        .some((entry) => entry.startsWith(regionPreferenceCookie + '='))
    )
      return;
    const legacy = readRegionPreference();
    if (
      legacy !== null &&
      (!legacy || regions.some((item) => item.code === legacy))
    ) {
      saveRegionPreference(legacy);
      if (legacy !== preferred) router.refresh();
    }
  }, [preferred, regions, router]);
  useEffect(() => {
    const refresh = () => router.refresh();
    const otherTab = (event: StorageEvent) => {
      if (event.key === feedbackIdentityEvent || event.key === regionStorageKey)
        refresh();
    };
    const closeMenu = (event: Event) => {
      const menu = accountMenu.current;
      if (
        menu?.open &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      )
        menu.open = false;
    };
    window.addEventListener('raui-session-changed', refresh);
    window.addEventListener('storage', otherTab);
    document.addEventListener('pointerdown', closeMenu);
    document.addEventListener('focusin', closeMenu);
    return () => {
      window.removeEventListener('raui-session-changed', refresh);
      window.removeEventListener('storage', otherTab);
      document.removeEventListener('pointerdown', closeMenu);
      document.removeEventListener('focusin', closeMenu);
    };
  }, [router]);
  useLayoutEffect(() => {
    if (search.current?.open)
      (regionOnly ? picker.current : query.current)?.focus();
  }, [regionOnly]);
  function openSearch(focusRegion: boolean) {
    setRegionOnly(focusRegion);
    setDraftRegion(region?.code ?? '');
    search.current?.showModal();
    (focusRegion ? picker.current : query.current)?.focus();
  }
  return (
    <div className="site-default-tools">
      <button
        type="button"
        className="site-region-trigger"
        title="Выбрать регион"
        aria-label={'Выбрать регион: ' + (region?.name ?? 'Все регионы')}
        onClick={() => openSearch(true)}
      >
        <Icon name="pin" />
        <span>{region?.name ?? 'Все регионы'}</span>
        <Icon name="down" />
      </button>
      <div className="site-tool-links">
        <button
          type="button"
          className="site-search-trigger"
          aria-label="Поиск недвижимости"
          title="Поиск недвижимости"
          onClick={() => openSearch(false)}
        >
          <ToolbarIcon name="search" />
        </button>
        <div className="site-personal-tools">
          {accountTools.map(({ href, label, icon }) => (
            <Entry key={href} href={href} signedIn={signedIn} title={label}>
              <ToolbarIcon name={icon} />
            </Entry>
          ))}
        </div>
        {signedIn ? (
          <button
            ref={publishTrigger}
            type="button"
            aria-haspopup="dialog"
            aria-label="Разместить объявление"
            className="site-post-action"
            onClick={() => publishChoice.current?.showModal()}
          >
            <Icon name="plus" />
            <span>Разместить объявление</span>
          </button>
        ) : (
          <Entry
            href="/account?action=publish"
            intent="publish"
            signedIn={false}
            title="Разместить объявление"
            className="site-post-action"
          >
            <Icon name="plus" />
            <span>Разместить объявление</span>
          </Entry>
        )}
        {signedIn ? (
          <details
            className="site-account-menu"
            ref={accountMenu}
            onToggle={(event) => setMenuOpen(event.currentTarget.open)}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') e.currentTarget.open = true;
            }}
            onPointerLeave={(e) => {
              if (
                e.pointerType === 'mouse' &&
                !e.currentTarget.contains(document.activeElement)
              )
                e.currentTarget.open = false;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.currentTarget.open = false;
                e.currentTarget.querySelector('summary')?.focus();
              }
            }}
            onClick={(e) => {
              if (e.target instanceof Element && e.target.closest('a'))
                e.currentTarget.open = false;
            }}
          >
            <summary>
              <Icon name="user" />
              <span>Личный кабинет</span>
              <Icon name="down" />
            </summary>
            <div className="site-account-panel">
              <Link href="/account">Перейти в кабинет</Link>
              <Link href="/account?section=contacts">Профиль и контакты</Link>
              <Link href="/account?tab=saved">Сохранённые поиски</Link>
              {approved && mayPublishForAgency(profile.role) && (
                <Link href="/account?section=wallet">Баланс</Link>
              )}
              {publisher && (
                <Link href="/account/listings">Мои объявления</Link>
              )}
              {publisher && approved && (
                <Link href="/account/listings#placement-report">
                  Отчёт о размещении
                </Link>
              )}
              {approved && publisher && (
                <Link href="/account?tab=messages&direction=incoming">
                  Заявки
                </Link>
              )}
              <Link href="/support">Справочный центр</Link>
              <SessionLogout destination="/" />
            </div>
          </details>
        ) : (
          <Entry
            href="/account"
            signedIn={false}
            title="Вход и регистрация"
            className="site-login-action"
          >
            <span className="site-login-label">Вход и регистрация</span>
            <span className="site-login-compact-label" aria-hidden="true">
              Войти
            </span>
          </Entry>
        )}
      </div>
      {signedIn && (
        <dialog
          ref={publishChoice}
          className="site-search-dialog"
          aria-label="Разместить объявление"
          onClose={() => publishTrigger.current?.focus()}
        >
          <div className="site-dialog-title">
            <h2>Разместить объявление</h2>
            <button
              type="button"
              aria-label="Закрыть выбор"
              onClick={() => publishChoice.current?.close()}
            >
              ×
            </button>
          </div>
          <div className="site-publish-choices">
            <Link
              href="/account/listings?status=draft"
              onClick={() => publishChoice.current?.close()}
            >
              Продолжить черновик
            </Link>
            <Link
              className="site-search-submit"
              href={listingCreationPath}
              onClick={() => publishChoice.current?.close()}
            >
              Создать объявление
            </Link>
          </div>
        </dialog>
      )}
      <dialog
        className="site-search-dialog"
        ref={search}
        aria-label={regionOnly ? 'Выбрать регион' : 'Найти недвижимость'}
      >
        <div className="site-dialog-title">
          <h2>{regionOnly ? 'Выбрать регион' : 'Найти недвижимость'}</h2>
          <button
            type="button"
            aria-label="Закрыть поиск"
            onClick={() => search.current?.close()}
          >
            ×
          </button>
        </div>
        <form
          method="get"
          action="/search"
          onSubmit={(event) => {
            if (regionOnly) event.preventDefault();
            saveRegionPreference(draftRegion);
            search.current?.close();
            if (regionOnly) router.refresh();
          }}
        >
          <label>
            Регион
            <select
              name="region"
              ref={picker}
              value={draftRegion}
              onChange={(e) => setDraftRegion(e.target.value)}
            >
              <option value="">Все регионы</option>
              {regions.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label hidden={regionOnly}>
            Что ищете?
            <input
              type="search"
              name="q"
              ref={query}
              disabled={regionOnly}
              maxLength={200}
              placeholder="Город, улица или жилой комплекс"
            />
          </label>
          <button type="submit" className="site-search-submit">
            {regionOnly ? 'Применить' : 'Показать объявления'}
          </button>
        </form>
      </dialog>
    </div>
  );
}
