'use client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  PanelLeft,
  ChevronRight,
  ArrowUpRight,
  RefreshCw,
  MessagesSquare,
  Flag,
  ScanSearch,
  UserRoundCheck,
  Activity,
  MessageCircleWarning,
  Building2,
  FileSpreadsheet,
  Star,
  Inbox as InboxIcon,
  ShieldCheck,
  ArrowLeft,
  Plus,
  X,
  UserRoundPlus,
} from 'lucide-react';
import type { StaffOverviewDto } from '@raui/types/core';
import { api, ApiError } from '../../lib/client';
import StaffTwoFactor from '../staff-two-factor';
import { SessionLogout } from '../staff-logout';
import { Drawer } from '../ui/drawer';
import { Topbar, menu, roleName, StaffMode, SearchBox, Empty } from './common';
import {
  reviewTitle,
  staffPages,
  staffSections,
  type Section,
  type StaffCase,
  type Identity,
  type StaffTab,
} from './staff-sections';
import { StaffTeam } from './staff-team';
import { StaffReview } from './staff-review';
import { Reports, ReportDetails } from './reports';
import { Inbox, filterThreads, initialFilter } from './chat';
import { countUnread, macros } from './inbox';
import type { Desk, Snapshot, Open, Panel, Run } from './model';
import { loadStaffSupport, replyStaffSupport } from './staff-support';

const entries = {
  ...menu,
  registrations: ['Регистрации', UserRoundCheck],
  reviews: ['Отзывы', Star],
  appeals: ['Жалобы на сообщения', MessageCircleWarning],
  feeds: ['Импорт XML', FileSpreadsheet],
  feedback: ['Предложения', InboxIcon],
  status: ['Состояние сайта', Activity],
} as const;
type SnapshotData = {
  user: Identity;
  account: ReturnType<typeof staffSections>;
  queue: StaffCase[];
  view: Snapshot;
  metrics?: StaffOverviewDto | undefined;
};
const urlFor = (s: Section) => staffPages[s];
async function queueRows() {
  const rows: StaffCase[] = [];
  const seen = new Set<string>();
  for (;;) {
    const after = rows.at(-1)?.id;
    const page = await api<StaffCase[]>(
      'v1/admin/moderation?limit=100' +
        (after ? '&after=' + encodeURIComponent(after) : ''),
    );
    for (const row of page) {
      if (seen.has(row.id)) throw Error('Повторная страница очереди');
      seen.add(row.id);
      rows.push(row);
    }
    if (page.length < 100) return rows;
  }
}
async function loadDesk(): Promise<SnapshotData> {
  const user = await api<Identity>('v1/auth/me');
  const account = staffSections(user);
  const { allowed, admin, permissions, rights } = account;
  const [queue, support, metrics] = await Promise.all([
    allowed.includes('moderation') ? queueRows() : [],
    allowed.includes('chat') || allowed.includes('reports')
      ? loadStaffSupport(permissions, admin)
      : { threads: [], complaints: [] },
    allowed.includes('overview')
      ? api<StaffOverviewDto>('v1/admin/overview')
      : undefined,
  ]);
  const view: Snapshot = {
    me: {
      id: user.id,
      role: admin ? 'admin' : 'moderator',
      rights,
      email: user.email,
      name: user.display_name || user.email,
    },
    queue: [],
    ...support,
    macros: macros.map((m) => ({
      ...m,
      text: m.text
        .replace('#rules', 'Правила размещения доступны в разделе «Помощь».')
        .replace('#calculator', 'Калькулятор доступен в разделе «Ипотека».'),
    })),
  };
  return { user, account, queue, view, metrics };
}
type Context = {
  desk: Desk;
  section: Section;
  data: SnapshotData;
  refresh: (note?: string) => Promise<void>;
  restricted: () => void;
  select: (s: Section, id?: string) => void;
  filter: typeof initialFilter;
  change: (f: typeof initialFilter) => void;
};
const WorkspaceContext = createContext<Context | null>(null);
function Dashboard({ data, select }: Pick<Context, 'data' | 'select'>) {
  const { queue, view, metrics } = data;
  const items = [
    {
      label: 'Модерация',
      count: queue.length,
      icon: ScanSearch,
      s: 'moderation',
      tone: 'red',
    },
    {
      label: 'Новые жалобы',
      count: view.complaints.filter((c) => c.status === 'open').length,
      icon: Flag,
      s: 'reports',
      tone: 'gold',
    },
    {
      label: 'Обращения',
      count: countUnread(view.threads),
      icon: MessagesSquare,
      s: 'chat',
      tone: 'blue',
    },
    {
      label: 'Новые пользователи',
      count: metrics?.administration?.newAccounts.today ?? 0,
      icon: UserRoundPlus,
      s: 'users',
      tone: 'violet',
    },
  ] as const;
  return (
    <>
      <div className="rd-heading">
        <h1>Обзор портала</h1>
        <button className="rd-primary" onClick={() => select('team')}>
          <Plus size={17} /> Сотрудники
        </button>
      </div>
      <div className="rd-stats">
        {items.map(({ label, count, icon: Icon, s, tone }) => (
          <button
            key={s}
            onClick={() => select(s)}
            className={'rd-card rd-stat rd-' + tone}
          >
            <span className="rd-row">
              <span className={'rd-square rd-' + tone}>
                <Icon size={18} />
              </span>
              {label}
            </span>
            <strong>{count}</strong>
            <span className="rd-line rd-muted">
              {s === 'users' ? 'Сегодня' : 'Ожидают проверки'}
              <ChevronRight size={16} />
            </span>
          </button>
        ))}
      </div>
      <div className="rd-staff-home">
        <section className="rd-card">
          <div className="rd-line">
            <h2>Очередь проверки</h2>
            <button className="rd-link" onClick={() => select('moderation')}>
              Все <ChevronRight size={15} />
            </button>
          </div>
          {queue.slice(0, 5).map((r) => (
            <button
              key={r.id}
              className="rd-item"
              onClick={() => select('moderation', r.id)}
            >
              <span className="rd-square rd-blue">
                <Building2 size={19} />
              </span>
              <span className="rd-column">
                <b>{reviewTitle(r.reviewScope, r.title)}</b>
                {r.reviewScope !== 'photo' && <small>{r.address}</small>}
              </span>
              <span className="rd-spacer" />
              <span
                className={
                  'rd-badge ' + (r.complaint_review ? 'rd-red' : 'rd-gold')
                }
              >
                {r.complaint_review ? 'Жалоба' : 'Проверка'}
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!queue.length && <Empty>Все объявления проверены</Empty>}
        </section>
        <section className="rd-card">
          <div className="rd-line">
            <h2>Обращения</h2>
            <button className="rd-link" onClick={() => select('chat')}>
              Все <ChevronRight size={15} />
            </button>
          </div>
          {view.threads.slice(0, 5).map((t) => (
            <button
              key={t.id}
              className="rd-item"
              onClick={() => select('chat', t.id)}
            >
              <span className="rd-square rd-blue">
                <MessagesSquare size={19} />
              </span>
              <span className="rd-column">
                <b>{t.name}</b>
                <small>{t.topic}</small>
              </span>
              <span className="rd-spacer" />
              <ChevronRight size={16} />
            </button>
          ))}
          {!view.threads.length && <Empty>Пока нет обращений</Empty>}
        </section>
      </div>
    </>
  );
}
export function StaffWorkArea() {
  const state = useContext(WorkspaceContext);
  if (!state) return null;
  const { data, desk, section, refresh, restricted, filter, change } = state;
  const { view } = data;
  return (
    <main className="rd-main" id="content">
      {section === 'overview' ? (
        <Dashboard {...state} />
      ) : section === 'team' ? (
        <StaffTeam />
      ) : section === 'moderation' ? (
        <StaffReview
          initial={desk.target}
          rows={data.queue}
          admin={data.account.admin}
          refresh={refresh}
          restricted={restricted}
        />
      ) : section === 'reports' ? (
        <Reports {...desk} />
      ) : section === 'chat' ? (
        <Inbox
          {...desk}
          rows={filterThreads(view.threads, filter)}
          filter={filter}
          onFilter={change}
        />
      ) : null}
    </main>
  );
}
function LoginHeader({ signingIn }: { signingIn: boolean }) {
  return (
    <header className="rd-staff-entry">
      <Link href="/" aria-label="РАУИ — на главную">
        <picture>
          {signingIn && (
            <source
              media="(prefers-color-scheme: dark)"
              srcSet="/raui-logo-sapphire-dark.svg"
            />
          )}
          <img
            src="/raui-logo-sapphire-light.svg"
            alt="РАУИ"
            width="118"
            height="48"
          />
        </picture>
      </Link>
      <Link href="/">
        <ArrowLeft size={16} /> На сайт
      </Link>
    </header>
  );
}
export function StaffPortal({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === '/admin/preview') return children;
  return (
    <StaffMode.Provider value={true}>
      <div className="rd-staff-wrap">
        <LoginHeader signingIn={path === '/admin/login'} />
        {path === '/admin/login' ? (
          children
        ) : (
          <StaffTwoFactor>
            <Workspace>{children}</Workspace>
          </StaffTwoFactor>
        )}
      </div>
    </StaffMode.Provider>
  );
}
function Workspace({ children }: { children: ReactNode }) {
  const path = usePathname(),
    router = useRouter();
  const [data, setData] = useState<SnapshotData>();
  const [filter, setFilter] = useState(initialFilter);
  const [target, setTarget] = useState('');
  const [panel, setPanel] = useState<{ panel: Panel; id: string }>();
  const [collapsed, collapse] = useState(false);
  const [fail, setFail] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, working] = useState(false);
  const [query, search] = useState('');
  const focus = useRef<HTMLElement | null>(null),
    generation = useRef(0),
    pendingNotice = useRef(''),
    last = useRef('');
  const hide = useCallback(() => {
    setPanel(undefined);
    search('');
  }, []);
  const clear = useCallback(() => {
    hide();
    setFilter(initialFilter);
    setTarget('');
    pendingNotice.current = '';
    setNotice('');
  }, [hide]);
  const restricted = useCallback(() => {
    generation.current++;
    setData(undefined);
    clear();
    setFail('Доступ изменился. Войдите в кабинет повторно.');
  }, [clear]);
  const refresh = useCallback(
    async (note = '') => {
      // A focus event or poll can supersede this request. Deliver its notice
      // with the newest successful snapshot of the same staff session.
      if (note) pendingNotice.current = note;
      const n = ++generation.current;
      try {
        const next = await loadDesk();
        if (generation.current !== n) return;
        const identity = JSON.stringify([
          next.user.id,
          next.user.role,
          next.account.permissions,
        ]);
        if (last.current !== identity) {
          clear();
          last.current = identity;
        }
        setFail('');
        setData(next);
        if (pendingNotice.current) {
          setNotice(pendingNotice.current);
          pendingNotice.current = '';
        }
      } catch (error) {
        if (n !== generation.current) return;
        if (error instanceof ApiError && [401, 403].includes(error.status))
          restricted();
        else {
          setData(undefined);
          clear();
          setFail('Не удалось получить данные кабинета. Повторите попытку.');
        }
      }
    },
    [clear, restricted],
  );
  const open: Open = useCallback((panel, id = '') => {
    focus.current = document.activeElement as HTMLElement;
    if (panel === 'report') {
      pendingNotice.current = '';
      setNotice('');
    }
    setPanel({ panel, id });
  }, []);
  useEffect(() => {
    const sync = () => {
      if (!document.hidden) void refresh();
    };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open('search');
      }
    };
    const timer = setInterval(sync, 15000);
    void refresh();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('keydown', key);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('keydown', key);
    };
  }, [refresh, open]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3700);
    return () => clearTimeout(timer);
  }, [notice]);
  const section =
    data?.account.allowed.find((s) => staffPages[s] === path) ??
    (path === '/admin' ? data?.account.allowed[0] : undefined);
  useEffect(() => {
    if (
      path === '/admin' &&
      section &&
      section !== 'overview' &&
      section !== 'moderation' &&
      section !== 'chat' &&
      section !== 'reports'
    )
      router.replace(staffPages[section]);
  }, [section, path, router]);
  useEffect(() => {
    if (!data || panel || path !== '/admin/support') return;
    const ticket = new URLSearchParams(location.search).get('ticket');
    if (!ticket) return;
    if (data.view.complaints.some((c) => c.id === ticket)) {
      router.replace('/admin/reports?ticket=' + encodeURIComponent(ticket));
    } else if (data.view.threads.some((t) => t.id === ticket) && !target) {
      queueMicrotask(() => setTarget(ticket));
    }
  }, [path, data, panel, router, target]);
  useEffect(() => {
    if (!data || path !== '/admin/reports') return;
    const ticket = new URLSearchParams(location.search).get('ticket');
    if (ticket && data.view.complaints.some((c) => c.id === ticket)) {
      history.replaceState(null, '', '/admin/reports');
      queueMicrotask(() => open('report', ticket));
    }
  }, [data, path, open]);
  if (!data || !section)
    return (
      <main id="content" className="rd-staff-loading">
        <ShieldCheck size={26} />
        <p role="status">
          {fail || (data ? 'Нет доступа к разделу.' : 'Открываем кабинет…')}
        </p>
        {fail && (
          <button onClick={() => window.location.reload()}>
            Повторить вход
          </button>
        )}
        {data && <Link href="/admin">Вернуться в кабинет</Link>}
        <SessionLogout destination="/admin/login" />
      </main>
    );
  const { view, account, queue } = data;
  const { groups, admin } = account;
  const isChat = section === 'chat';
  const select = (s: Section, id = '') => {
    clear();
    setTarget(id);
    router.push(urlFor(s));
  };
  const run: Run = async (cmd, note) => {
    if (cmd.op !== 'reply' || busy) return;
    working(true);
    try {
      await replyStaffSupport(cmd.id, cmd.text);
      await refresh(note ?? 'Ответ отправлен');
      return {};
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status))
        restricted();
      else if (view.complaints.some((item) => item.id === cmd.id)) {
        if (error instanceof ApiError && error.status === 409) {
          await refresh();
          return { error: 'На жалобу уже ответили. Ваш вариант не отправлен.' };
        }
      } else setNotice('Не удалось отправить ответ. Обновите обращение.');
    } finally {
      working(false);
    }
  };
  const desk: Desk = {
    tab: section in menu ? (section as StaffTab) : 'overview',
    view,
    target,
    open,
    busy,
    run,
    go: (tab, id = '') => {
      if (tab === 'chat') {
        setTarget(id);
        if (!id && location.search) history.replaceState(null, '', path);
      }
    },
    unreadChats: countUnread(
      isChat ? filterThreads(view.threads, filter) : view.threads,
    ),
  };
  const counts: Partial<Record<Section, number>> = {
    moderation: queue.length,
    reports: view.complaints.filter((r) => r.status === 'open').length,
    chat: desk.unreadChats,
  };
  const nav = (mobile = false) => (
    <div className="rd-sidebar">
      {!mobile && (
        <div className="rd-mark">
          <Link href="/admin" aria-label="РАУИ — кабинет">
            <img
              src="/raui-logo-sapphire-light.svg"
              width="103"
              height="43"
              alt="РАУИ"
            />
          </Link>
          <button
            className="rd-icon"
            onClick={() => collapse(!collapsed)}
            aria-label="Свернуть или раскрыть меню"
          >
            <PanelLeft size={18} />
          </button>
        </div>
      )}
      <nav aria-label="Разделы кабинета">
        {groups.map((group) => (
          <div className="rd-group" key={group.label}>
            <div>{group.label}</div>
            {group.items.map((s) => {
              const [name, Icon] = entries[s],
                count = counts[s];
              return (
                <button
                  type="button"
                  className={'rd-nav ' + (s === section ? 'rd-current' : '')}
                  key={s}
                  title={name}
                  aria-label={name}
                  aria-current={s === section ? 'page' : undefined}
                  onClick={() => select(s)}
                >
                  <Icon size={19} />
                  <span>{name}</span>
                  {count !== undefined && (
                    <b className={s === 'moderation' && count ? 'rd-red' : ''}>
                      {count}
                    </b>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      {!mobile && (
        <Link className="rd-stamp" href="/">
          <ArrowUpRight size={16} />
          <span>Перейти на сайт</span>
        </Link>
      )}
    </div>
  );
  const title =
    panel?.panel === 'navigation'
      ? 'Меню'
      : panel?.panel === 'profile'
        ? 'Профиль'
        : panel?.panel === 'search'
          ? 'Поиск по кабинету'
          : 'Рассмотрение жалобы';
  return (
    <WorkspaceContext.Provider
      value={{
        data,
        desk,
        section,
        refresh,
        restricted,
        select,
        filter,
        change: (f) => {
          desk.go('chat');
          setFilter(f);
        },
      }}
    >
      <div
        className={'rd rd-layout rd-staff' + (collapsed ? ' rd-compact' : '')}
      >
        <aside>{nav()}</aside>
        <div className="rd-workspace">
          <Topbar desk={desk} label={entries[section][0]} />
          <div
            key={section + data.user.id + account.permissions.join(',')}
            className="rd-staff-section"
          >
            {children}
          </div>
        </div>
        {notice && (
          <div role="status" className="rd-toast">
            {notice}
          </div>
        )}
        <Drawer
          open={!!panel}
          onOpenChange={(visible) => {
            if (!visible) hide();
          }}
          title={title}
          appearance="navy"
          returnFocus={focus}
        >
          {panel && (
            <div className="rd rd-sheet" data-admin-panel={panel.panel}>
              <button
                className="rd-icon rd-dismiss"
                onClick={hide}
                aria-label="Закрыть"
              >
                <X size={18} />
              </button>
              {panel.panel === 'navigation' ? (
                <>
                  <span className="rd-menu-role rd-badge rd-blue">
                    {roleName(admin)}
                  </span>
                  {nav(true)}
                </>
              ) : panel.panel === 'profile' ? (
                <div className="rd-stack rd-staff-profile">
                  <h2>{view.me.name}</h2>
                  <span>{view.me.email}</span>
                  <b>{roleName(admin)}</b>
                  <button
                    className="rd-outline"
                    onClick={() => {
                      hide();
                      void refresh();
                    }}
                  >
                    <RefreshCw size={16} /> Обновить данные
                  </button>
                  <Link href="/">Перейти на сайт</Link>
                  <SessionLogout destination="/admin/login" />
                </div>
              ) : panel.panel === 'search' ? (
                <div className="rd-stack">
                  <SearchBox
                    label="Найти раздел"
                    value={query}
                    onChange={search}
                  />
                  {account.allowed
                    .filter((s) =>
                      entries[s][0].toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((s) => (
                      <button
                        type="button"
                        className="rd-item"
                        onClick={() => select(s)}
                        key={s}
                      >
                        {entries[s][0]}
                        <ChevronRight size={16} />
                      </button>
                    ))}
                </div>
              ) : panel.panel === 'report' ? (
                <ReportDetails
                  key={panel.id}
                  {...desk}
                  id={panel.id}
                  hide={() =>
                    setPanel((current) =>
                      current === panel ? undefined : current,
                    )
                  }
                />
              ) : null}
            </div>
          )}
        </Drawer>
      </div>
    </WorkspaceContext.Provider>
  );
}
