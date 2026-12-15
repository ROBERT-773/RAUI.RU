'use client';

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import RegionChooser from './region-chooser';
import { regionHref, type RegionChoice } from '../lib/region-route';
import { decodeSearchDefinition } from '../lib/search-url-definition';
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
  readLocalityPreference,
  subscribeRegion,
  saveRegionPreference,
  regionStorageKey,
  regionPreferenceCookie,
} from '../lib/region-preference';

const shapes = {
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
  chat: 'M3 4h18v13H9l-5 4v-4H3z',
  heart: 'M12 20 3.8 12a5.3 5.3 0 0 1 8.2-6.7 5.3 5.3 0 0 1 8.2 6.7z',
  bell: 'M4 17h16l-2-3v-4a6 6 0 0 0-12 0v4zm6 3a2 2 0 0 0 4 0',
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
  const pathname = usePathname();
  const params = useSearchParams();
  const query = useRef<HTMLInputElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const stored = useSyncExternalStore(
    subscribeRegion,
    readRegionPreference,
    () => null,
  );
  const savedCity = useSyncExternalStore(
    subscribeRegion,
    readLocalityPreference,
    () => '',
  );
  const explicit = pathname === '/search' ? params.get('region') : null;
  const definition =
    pathname === '/search' && explicit === null && params.get('definition')
      ? decodeSearchDefinition(params.get('definition')!)
      : undefined;
  const activeCode =
    explicit ??
    (definition ? (definition.regionCode ?? '') : (stored ?? preferred));
  const region = regions.find((item) => item.code === activeCode);
  const activeCity =
    explicit !== null
      ? params.get('locality')
      : definition
        ? definition.locality
        : savedCity;
  const locality =
    region &&
    typeof activeCity === 'string' &&
    activeCity.length <= 150 &&
    !/\p{Cc}/u.test(activeCity)
      ? activeCity.trim()
      : '';
  const placeName = locality || region?.name || 'Вся Россия';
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
  const [choosing, setChoosing] = useState(false);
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
      saveRegionPreference(legacy, readLocalityPreference());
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
  function applyPlace(choice: RegionChoice) {
    saveRegionPreference(choice.code, choice.locality);
    setChoosing(false);
    if (
      pathname === '/' ||
      pathname === '/search' ||
      /^\/(?:moskva\/)?(kupit|snyat|region)(?:-|\/|$)/.test(pathname)
    ) {
      router.push(regionHref(choice, pathname, window.location.search));
    } else router.refresh();
  }
  function openSearch() {
    setDraftRegion(region?.code ?? '');
    search.current?.showModal();
    query.current?.focus();
  }
  return (
    <div className="site-default-tools">
      {choosing && (
        <RegionChooser
          regions={regions}
          current={{ code: region?.code ?? '', ...(locality && { locality }) }}
          onApply={applyPlace}
          onDismiss={() => setChoosing(false)}
        />
      )}
      <button
        type="button"
        className="site-region-trigger"
        title="Выбрать регион"
        aria-label={'Выбрать регион: ' + placeName}
        aria-expanded={choosing}
        aria-haspopup="dialog"
        onClick={() => setChoosing(true)}
      >
        <Icon name="pin" />
        <span>{placeName}</span>
        <Icon name="down" />
      </button>
      <div className="site-tool-links">
        <button
          type="button"
          aria-label="Поиск недвижимости"
          title="Поиск недвижимости"
          onClick={openSearch}
        >
          <Icon name="search" />
        </button>
        <div className="site-personal-tools">
          {accountTools.map(({ href, label, icon }) => (
            <Entry key={href} href={href} signedIn={signedIn} title={label}>
              <Icon name={icon} />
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
            <Icon name="user" />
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
        aria-label="Найти недвижимость"
      >
        <div className="site-dialog-title">
          <h2>Найти недвижимость</h2>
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
          onSubmit={() => {
            saveRegionPreference(
              draftRegion,
              draftRegion === region?.code ? locality : '',
            );
            search.current?.close();
          }}
        >
          <label>
            Регион
            <select
              name="region"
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
          {locality && draftRegion === region?.code && (
            <input type="hidden" name="locality" value={locality} />
          )}
          <label>
            Что ищете?
            <input
              type="search"
              name="q"
              ref={query}
              maxLength={200}
              placeholder="Город, улица или жилой комплекс"
            />
          </label>
          <button type="submit" className="site-search-submit">
            Показать объявления
          </button>
        </form>
      </dialog>
    </div>
  );
}
