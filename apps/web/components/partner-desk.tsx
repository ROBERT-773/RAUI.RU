'use client';
import Link from 'next/link';
import Image from 'next/image';
import {
  Building2,
  ChevronRight,
  CircleUserRound,
  Grid2X2,
  House,
  List,
  Search,
  UsersRound,
  SquarePlus,
} from 'lucide-react';
import {
  useState,
  useRef,
  useEffect,
  type MouseEvent,
  type ReactNode,
  type RefCallback,
} from 'react';
import { api, setCsrf } from '../lib/client';
import { accountTabs, type AccountTab } from '../lib/account-tabs';
import {
  canReadAccountTab,
  type WorkspaceRole,
  type WorkspaceAccess,
} from '../lib/account-workspace';
import {
  announceFeedbackIdentityChange,
  clearFeedbackDraft,
} from '../lib/feedback-draft';
import { clearPublishIntent, listingCreationPath } from '../lib/publish-intent';
import {
  readRegionPreference,
  saveRegionPreference,
} from '../lib/region-preference';
import Account from './account';
import { NewSupportTicket } from './support-ticket';
import DeskHelp from './desk-help';
import { Drawer, useMobileCabinetViewport } from './ui/drawer';
import s from './partner-desk.module.css';

export const deskPages = {
  home: 'Главная',
  clients: 'Мои клиенты',
  analytics: 'Аналитика',
  listings: 'Мои объявления',
  company: 'Моя компания',
  team: 'Сотрудники',
  wallet: 'Кошелёк',
  contact: 'Профиль',
  activity: 'Личное',
  card: 'Моя карточка',
  organizations: 'Мои организации',
  feeds: 'XML-выгрузки',
  search: 'Поиск недвижимости',
  favorite: 'Избранное',
  projects: 'Проекты застройщика',
} as const;
export type DeskPage = keyof typeof deskPages;
export function deskPageLabel(page: DeskPage, role: WorkspaceRole) {
  if (page === 'contact') return 'Профиль и контакты';
  if (page === 'analytics' && role === 'owner') return 'Статистика объявлений';
  if (role === 'developer') {
    if (page === 'company') return 'Компания';
    if (page === 'analytics') return 'Аналитика компании';
  }
  return deskPages[page];
}
export function deskHref(page: DeskPage) {
  if (page === 'search') return '/search';
  if (page === 'favorite') return '/account?tab=favorite';
  if (page === 'listings') return '/account/listings';
  if (page === 'contact') return '/account?section=contacts';
  if (page === 'home') return '/account';
  return '/account?section=' + page;
}
const paths = {
  home: 'M3 11 12 3l9 8v10h-7v-6h-4v6H3z',
  listings: 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  clients:
    'M3 21v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a4 4 0 0 1 0 7m2 4a6 6 0 0 1 3 5',
  analytics: 'M3 20h18M5 16v-5m6 5V6m6 10V3',
  wallet: 'M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v3h5',
  company: 'M3 21h18M5 21V3h12v18M9 7h1m3 0h1m-5 4h1m3 0h1m-5 4h1m3 0h1',
  team: 'M2 20v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M16 4a3.5 3.5 0 0 1 0 7m2 3a5 5 0 0 1 4 5',
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  bell: 'M4 17h16l-2-3v-4a6 6 0 0 0-12 0v4zm6 3a2 2 0 0 0 4 0',
  heart: 'M12 20 3.8 12a5.3 5.3 0 0 1 8.2-6.7 5.3 5.3 0 0 1 8.2 6.7z',
  chat: 'M3 4h18v13H9l-5 4v-4H3z',
  support:
    'M4 14v-3a8 8 0 0 1 16 0v6a3 3 0 0 1-3 3h-4M4 11h3v6H4zM17 11h3v6h-3z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
  plus: 'M12 4v16M4 12h16',
  arrow: 'm9 5 7 7-7 7',
  card: 'M3 4h18v16H3zM7 15c1-3 5-3 6 0m-1-6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m4-1h2m-2 4h2',
  contact: 'M3 4h18v16H3zM4 6l8 6 8-6',
  organizations: 'M3 21h18M5 21V4h9v17m0-11h5v11M8 8h3m-3 4h3m-3 4h3',
  feeds:
    'M4 4a16 16 0 0 1 16 16M4 10a10 10 0 0 1 10 10m-7-1a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  favorite: 'M12 20 3.8 12a5.3 5.3 0 0 1 8.2-6.7 5.3 5.3 0 0 1 8.2 6.7z',
  projects: 'M3 21h18M5 21V7h6v14m0-17h8v17M7 11h2m-2 4h2m4-7h4m-4 4h4m-4 4h4',
} as const;
const sectionTones: Partial<Record<keyof typeof paths, string>> = {
  listings: 'listings',
  clients: 'clients',
  analytics: 'analytics',
  company: 'company',
  organizations: 'company',
  team: 'team',
  wallet: 'wallet',
  chat: 'messages',
};
function Icon({ name }: { name: keyof typeof paths }) {
  const tone = sectionTones[name];
  return (
    <svg
      aria-hidden="true"
      className={tone ? s.sectionGlyph : undefined}
      data-cabinet-tone={tone}
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
const agencyLinks = [
  'home',
  'clients',
  'analytics',
  'listings',
  'company',
  'team',
  'wallet',
] as const;
const agentLinks = [
  'home',
  'listings',
  'clients',
  'analytics',
  'card',
  'wallet',
  'contact',
  'organizations',
  'feeds',
] as const;
const roleLinks = {
  agency: agencyLinks,
  agent: agentLinks,
  buyer: ['home', 'search', 'favorite', 'organizations', 'contact'],
  owner: ['home', 'listings', 'analytics', 'organizations', 'contact'],
  developer: [
    'home',
    'projects',
    'listings',
    'company',
    'team',
    'analytics',
    'organizations',
    'contact',
  ],
} as const;
const mobilePages = {
  agency: ['home', 'listings', 'publish', 'clients'],
  agent: ['home', 'listings', 'publish', 'clients'],
  buyer: ['home', 'search', 'favorite'],
  owner: ['home', 'listings', 'analytics'],
  developer: ['home', 'projects', 'listings', 'company'],
} as const;
const mobilePageInfo = {
  home: ['Главная', House],
  listings: ['Объекты', List],
  clients: ['Клиенты', UsersRound],
  search: ['Поиск', Search],
  favorite: ['Избранное', null],
  analytics: ['Аналитика', null],
  projects: ['Проекты', Building2],
  company: ['Компания', Building2],
} as const;
type DeskPane = 'chat' | 'support' | 'search' | 'menu';
const agentHints: Record<(typeof agentLinks)[number], string> = {
  home: 'Ваши объекты, статистика и заполнение личной карточки.',
  listings:
    'Продолжите черновик, откройте объект или проверьте статус публикации.',
  clients: 'Обращения покупателей, переписка и история работы с клиентами.',
  analytics:
    'Посмотрите личные объекты и интерес покупателей за последние 14 дней.',
  card: 'Измените фото, описание, регионы работы и услуги.',
  wallet: 'Посмотрите баланс, операции и лимиты пакетов.',
  contact:
    'Подтвердите почту и телефон, добавьте контакт или измените настройки входа.',
  organizations:
    'Здесь ваши приглашения, код для агентства и членство в организациях.',
  feeds: 'Настройте ссылки для передачи объявлений в другие сервисы.',
};
export default function PartnerDesk({
  name,
  page,
  heading,
  children,
  logout,
  dirty = false,
  role = 'agency',
  access = 'approved',
  canPost = true,
  activeTab,
  headingRef,
  userId,
  onTab,
}: {
  name: string;
  page: DeskPage;
  heading: string;
  children: ReactNode;
  logout?: ReactNode;
  dirty?: boolean;
  role?: WorkspaceRole;
  access?: WorkspaceAccess;
  canPost?: boolean;
  activeTab?: AccountTab;
  headingRef?: RefCallback<HTMLHeadingElement>;
  userId?: string;
  onTab?: (tab: AccountTab) => void;
}) {
  const [pane, setPane] = useState<DeskPane>('menu'),
    [launcher, setLauncher] = useState<DeskPane>('menu'),
    [drawerOpen, setDrawerOpen] = useState(false),
    [region, setRegion] = useState(''),
    [regions, setRegions] = useState<{ code: string; name: string }[]>([]),
    [unread, setUnread] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const chatTrigger = useRef<HTMLButtonElement>(null);
  const supportTrigger = useRef<HTMLButtonElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const returnFocus =
    launcher === 'search'
      ? searchTrigger
      : launcher === 'chat'
        ? chatTrigger
        : launcher === 'support'
          ? supportTrigger
          : menuTrigger;
  function openPane(next: DeskPane) {
    setPane(next);
    setLauncher(next);
    setDrawerOpen(true);
  }
  function closeMenuOnLink(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    setDrawerOpen(false);
  }
  const fullAccess = access === 'approved';
  const mobileViewport = useMobileCabinetViewport();
  const [photo, setPhoto] = useState<{
    userId: string;
    imageId: string;
  } | null>(null);
  useEffect(() => {
    if (role !== 'agent' || !userId || access === 'rejected') return;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      api<{ profile: { imageId?: string | null } | null }>(
        'v1/search/professional-profile',
      )
        .then(({ profile }) => {
          if (current === request)
            setPhoto(
              profile?.imageId ? { userId, imageId: profile.imageId } : null,
            );
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener('raui-profile-saved', refresh);
    return () => {
      request++;
      window.removeEventListener('raui-profile-saved', refresh);
    };
  }, [role, userId, access]);
  const links =
    access === 'rejected'
      ? (['home', 'contact'] as const)
      : roleLinks[role].filter(
          (link) => role !== 'buyer' || fullAccess || link !== 'organizations',
        );
  const personalPages = accountTabs.filter(([key]) =>
    canReadAccountTab(role, access, key),
  );
  const lockedPage = (key: DeskPage) =>
    access === 'pending' &&
    (['clients', 'wallet', 'feeds', 'organizations'].includes(key) ||
      (role === 'agency' && key === 'analytics') ||
      (role === 'developer' && ['company', 'team', 'analytics'].includes(key)));
  const currentPage = (key: DeskPage) =>
    page === key ||
    (key === 'favorite' && page === 'activity' && activeTab === 'favorite');
  const publishHref =
    fullAccess && canPost ? listingCreationPath : '/account?action=publish';
  const primaryPages = mobilePages[role].filter((key) =>
    key === 'publish'
      ? fullAccess && canPost
      : links.some((item) => item === key) && !lockedPage(key),
  );
  const showPublish = primaryPages.includes('publish');
  const moreActive = !primaryPages.some(
    (key) => key !== 'publish' && currentPage(key),
  );
  const menuLinks = links.filter((key) => !lockedPage(key));
  // Put the wallet within thumb reach even on the shortest screens.
  if (role === 'agency' || role === 'agent')
    menuLinks.sort((a, b) => Number(b === 'wallet') - Number(a === 'wallet'));
  useEffect(() => {
    if (!drawerOpen || pane !== 'search') return;
    let live = true;
    api<{ items: { code: string; name: string }[] }>('v1/regions')
      .then((r) => {
        if (!live || !Array.isArray(r.items)) return;
        setRegions(r.items);
        try {
          const saved = readRegionPreference();
          if (saved && r.items.some((item) => item.code === saved))
            setRegion(saved);
        } catch {
          /* Search also works without browser storage. */
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [drawerOpen, pane]);
  useEffect(() => {
    if (!fullAccess) return;
    let live = true;
    const check = () =>
      api<{ items: { read_at: string | null }[] }>('v1/account/notifications')
        .then((r) => {
          if (live)
            setUnread(r.items?.some((n) => n.read_at === null) ?? false);
        })
        .catch(() => {});
    void check();
    window.addEventListener('focus', check);
    window.addEventListener('raui-inbox-read', check);
    return () => {
      live = false;
      window.removeEventListener('focus', check);
      window.removeEventListener('raui-inbox-read', check);
    };
  }, [fullAccess]);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase();
  const sessionExit = logout ?? (
    <button
      type="button"
      onClick={async () => {
        if (
          dirty &&
          !window.confirm(
            'В объявлении есть несохранённые правки. Выйти без сохранения?',
          )
        )
          return;
        try {
          await api('v1/auth/logout', 'POST');
          if (userId) clearPublishIntent(userId);
          clearFeedbackDraft();
          announceFeedbackIdentityChange();
          setCsrf('');
          window.dispatchEvent(new Event('raui-session-changed'));
          window.location.assign('/account');
        } catch {
          setLogoutError('Не удалось выйти из аккаунта. Попробуйте ещё раз.');
        }
      }}
    >
      Выйти
    </button>
  );
  return (
    <div className={`${s.desk} ${s.dashboardDesk}`}>
      <aside className={s.side}>
        <Link className={s.person} href={deskHref('contact')}>
          <span className={s.avatar} aria-hidden="true">
            {role === 'agent' && photo && photo.userId === userId ? (
              <Image
                unoptimized
                width={42}
                height={42}
                alt=""
                src={
                  '/api/v1/search/professional-profile/image/' +
                  encodeURIComponent(photo.imageId)
                }
              />
            ) : (
              initials || 'А'
            )}
          </span>
          <span>
            <strong>{name || 'Профиль'}</strong>
            <small>Настройки аккаунта</small>
          </span>
          <Icon name="arrow" />
        </Link>
        <nav
          aria-label={
            role === 'agency' || role === 'agent'
              ? 'Разделы кабинета партнёра'
              : 'Разделы аккаунта'
          }
        >
          <div className={s.sections}>
            {links.map((k) => {
              const label = deskPageLabel(k, role);
              const locked = lockedPage(k);
              return (
                <div className={s.menuRow} key={k}>
                  {locked ? (
                    <span
                      role="link"
                      aria-disabled="true"
                      className={s.disabledLink}
                    >
                      <Icon name={k} />
                      {label}
                    </span>
                  ) : (
                    <Link
                      href={deskHref(k)}
                      aria-current={currentPage(k) ? 'page' : undefined}
                    >
                      <Icon name={k} />
                      {label}
                    </Link>
                  )}
                  {role === 'agent' && k in agentHints && (
                    <DeskHelp
                      label={label}
                      text={
                        agentHints[k as keyof typeof agentHints] +
                        (locked
                          ? ' Раздел откроется после одобрения регистрации.'
                          : '')
                      }
                      hoverRow
                    />
                  )}
                  {role !== 'agent' && locked && (
                    <DeskHelp
                      label={label}
                      text="Раздел откроется после одобрения регистрации."
                      hoverRow
                    />
                  )}
                </div>
              );
            })}
            {role === 'agency' && (
              <Link href={deskHref('contact') + '#verify-primary-phone'}>
                Подтверждение телефона
              </Link>
            )}
          </div>
        </nav>
        {access !== 'rejected' && (
          <div className={s.actions}>
            {role !== 'buyer' && (
              <Link className={s.post} href={publishHref}>
                <Icon name="plus" />{' '}
                {fullAccess && canPost
                  ? 'Разместить объявление'
                  : 'Подготовиться к размещению'}
              </Link>
            )}
            {fullAccess && (
              <div className={s.shortcuts}>
                <button
                  ref={searchTrigger}
                  type="button"
                  aria-label="Поиск недвижимости"
                  title={
                    regions.find((r) => r.code === region)?.name ??
                    'Поиск по всем регионам'
                  }
                  onClick={() => openPane('search')}
                >
                  <Icon name="search" />
                </button>
                {role !== 'buyer' && (
                  <Link
                    href="/account?tab=favorite"
                    aria-label="Избранное"
                    title="Избранное"
                  >
                    <Icon name="heart" />
                  </Link>
                )}
                <button
                  ref={chatTrigger}
                  type="button"
                  aria-label="Открыть чат"
                  title="Чат"
                  onClick={() => openPane('chat')}
                >
                  <Icon name="chat" />
                </button>
                <Link
                  href="/account?tab=notifications"
                  className={unread ? s.unread : undefined}
                  aria-label={
                    unread ? 'Уведомления — есть непрочитанные' : 'Уведомления'
                  }
                  title="Уведомления"
                >
                  <Icon name="bell" />
                </Link>
              </div>
            )}
          </div>
        )}
        <details
          className={s.utilities}
          open={page === 'activity' || undefined}
        >
          <summary>Личное и настройки</summary>
          {role === 'agency' && (
            <Link href={deskHref('contact')}>Профиль и контакты</Link>
          )}
          {personalPages.map(([key, label]) =>
            onTab ? (
              <button
                className={s.tabButton}
                key={key}
                type="button"
                aria-pressed={page === 'activity' && activeTab === key}
                onClick={() => onTab(key)}
              >
                {label}
              </button>
            ) : (
              <Link
                key={key}
                href={'/account?tab=' + key}
                aria-current={
                  page === 'activity' && activeTab === key ? 'page' : undefined
                }
              >
                {label}
              </Link>
            ),
          )}
          <button
            ref={supportTrigger}
            type="button"
            className={s.help}
            aria-haspopup="dialog"
            onClick={() => openPane('support')}
          >
            <Icon name="support" /> Служба поддержки
          </button>
          {sessionExit}
          {logoutError && <p role="alert">{logoutError}</p>}
        </details>
      </aside>
      <div className={s.main}>
        <div className={s.pageHeader}>
          <h1 tabIndex={-1} ref={headingRef}>
            {heading}
          </h1>
          {mobileViewport && page === 'home' && (
            <Link href={deskHref('contact')} className={s.mobileProfile}>
              <CircleUserRound size={18} aria-hidden="true" />
              Профиль
            </Link>
          )}
        </div>
        {children}
        {role === 'agency' && page === 'home' && (
          <details>
            <summary>Обновления РАУИ · Поиск по карте</summary>
            <article>
              <time dateTime="2026-11-29">29 ноября 2026</time>
              <h3>Выбор области на карте</h3>
              <p>
                Откройте карту, нажмите «Выделить область» и обведите
                интересующий район.
              </p>
              <Link href="/search?mode=map">Открыть карту</Link>
            </article>
          </details>
        )}
      </div>
      {mobileViewport && (
        <nav className={s.mobileTabs} aria-label="Быстрая навигация кабинета">
          {primaryPages.map((key) => {
            if (key === 'publish')
              return (
                <Link
                  key={key}
                  href={publishHref}
                  className={s.mobilePost}
                  aria-label="Разместить объявление"
                  prefetch={false}
                >
                  <SquarePlus aria-hidden="true" size={22} />
                  <span>Разместить</span>
                </Link>
              );
            const [label, Glyph] = mobilePageInfo[key];
            return (
              <Link
                key={key}
                href={deskHref(key)}
                aria-current={currentPage(key) ? 'page' : undefined}
              >
                {Glyph ? (
                  <Glyph
                    size={22}
                    aria-hidden="true"
                    className={sectionTones[key] ? s.sectionGlyph : undefined}
                    data-cabinet-tone={sectionTones[key]}
                  />
                ) : (
                  <Icon name={key} />
                )}
                <span>{label}</span>
              </Link>
            );
          })}
          <button
            ref={menuTrigger}
            aria-current={moreActive ? 'page' : undefined}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={drawerOpen && launcher === 'menu'}
            onClick={() => openPane('menu')}
          >
            <Grid2X2 size={22} aria-hidden="true" />
            <span>Ещё</span>
          </button>
        </nav>
      )}
      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        returnFocus={returnFocus}
        appearance="navy"
        title={
          {
            menu: 'Разделы кабинета',
            search: 'Поиск недвижимости',
            chat: 'Чат',
            support: 'Служба поддержки',
          }[pane]
        }
      >
        <div className={s.drawerContent}>
          {pane === 'menu' && (
            <div className={s.deskMenuSheet}>
              {!showPublish && access !== 'rejected' && role !== 'buyer' && (
                <Link
                  className={s.post}
                  href={publishHref}
                  onClick={closeMenuOnLink}
                >
                  <Icon name="plus" />
                  {fullAccess && canPost
                    ? 'Разместить объявление'
                    : 'Подготовиться к размещению'}
                </Link>
              )}
              {menuLinks.map((key) => (
                <Link
                  key={key}
                  href={deskHref(key)}
                  aria-current={currentPage(key) ? 'page' : undefined}
                  onClick={closeMenuOnLink}
                >
                  <Icon name={key} />
                  {deskPageLabel(key, role)}
                  <ChevronRight
                    className={s.sheetArrow}
                    size={17}
                    aria-hidden="true"
                  />
                </Link>
              ))}
              {!links.some((item) => item === 'contact') && (
                <Link
                  href={deskHref('contact')}
                  onClick={closeMenuOnLink}
                  aria-current={currentPage('contact') ? 'page' : undefined}
                >
                  <CircleUserRound size={20} aria-hidden="true" /> Профиль и
                  контакты
                </Link>
              )}
              {role === 'agency' && fullAccess && canPost && (
                <Link
                  href="/account/listings?tab=feed"
                  onClick={closeMenuOnLink}
                >
                  <Icon name="feeds" /> {deskPages.feeds}
                  <ChevronRight
                    className={s.sheetArrow}
                    size={17}
                    aria-hidden="true"
                  />
                </Link>
              )}
              {fullAccess && (
                <>
                  <button type="button" onClick={() => setPane('search')}>
                    <Icon name="search" /> Поиск недвижимости
                  </button>
                  <button type="button" onClick={() => setPane('chat')}>
                    <Icon name="chat" /> Чат
                  </button>
                </>
              )}
              {personalPages
                .filter(([key]) => key !== 'messages')
                .map(([key, label]) => (
                  <Link
                    key={key}
                    href={'/account?tab=' + key}
                    aria-current={
                      page === 'activity' && activeTab === key
                        ? 'page'
                        : undefined
                    }
                    onClick={closeMenuOnLink}
                  >
                    {label}
                  </Link>
                ))}
              <button type="button" onClick={() => setPane('support')}>
                <Icon name="support" /> Служба поддержки
              </button>
              {sessionExit}
              {logoutError && <p role="alert">{logoutError}</p>}
            </div>
          )}
          {pane === 'search' && (
            <form action="/search">
              <label>
                Регион
                <select
                  value={region}
                  name="region"
                  onChange={(e) => {
                    setRegion(e.target.value);
                    saveRegionPreference(e.target.value);
                  }}
                >
                  <option value="">Все регионы</option>
                  {regions.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Что ищете?
                <input
                  name="q"
                  type="search"
                  placeholder="Например, квартира у метро"
                  maxLength={200}
                />
              </label>
              <button className={s.primary}>Найти недвижимость</button>
            </form>
          )}
          {pane === 'chat' && (
            <>
              <button onClick={() => setPane('support')}>
                Написать в поддержку
              </button>
              <Account initialTab="messages" messagesOnly />
            </>
          )}
          {pane === 'support' && (
            <NewSupportTicket signedIn initialTopic="other" articles={[]} />
          )}
        </div>
      </Drawer>
    </div>
  );
}
