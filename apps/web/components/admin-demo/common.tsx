import { createContext, useContext } from 'react';
import {
  PanelLeft,
  LayoutGrid,
  ScanSearch,
  Flag,
  MessagesSquare,
  Users,
  ContactRound,
  Landmark,
  WalletCards,
  Settings2,
  History,
  Search,
  ChevronRight,
  ShieldCheck,
  Building2,
  ChevronsUpDown,
  ArrowUpRight,
  type LucideIcon,
} from 'lucide-react';
import { sections, type Desk, type Tab } from './model';
export const menu: Record<Tab, [string, LucideIcon]> = {
  overview: ['Обзор', LayoutGrid],
  moderation: ['Модерация', ScanSearch],
  reports: ['Жалобы', Flag],
  chat: ['Обращения', MessagesSquare],
  users: ['Пользователи', Users],
  team: ['Сотрудники', ContactRound],
  leads: ['Ипотечные заявки', Landmark],
  payments: ['Платежи', WalletCards],
  audit: ['Журнал действий', History],
  settings: ['Настройки', Settings2],
};
export const roleName = (owner: boolean) =>
  owner ? 'Администратор' : 'Модератор';
export const StaffMode = createContext(false);
const faces: Record<string, number> = {
  Роберт: 1,
  'Мария Соколова': 5,
  'Дмитрий Волков': 6,
  'Ирина Белова': 2,
  'Анна Крылова': 8,
  'Михаил Лебедев': 4,
  'Ольга Морозова': 7,
  'Алексей Орлов': 11,
  'Павел Власов': 9,
  'Елена Кузнецова': 0,
  'Алина Миронова': 10,
};
export function Avatar({
  name,
  size = 38,
  company = false,
}: {
  name: string;
  size?: number;
  company?: boolean;
}) {
  const n = useContext(StaffMode) ? undefined : faces[name];
  return (
    <span
      aria-hidden
      className="rd-avatar"
      style={{
        width: size,
        height: size,
        ...(n !== undefined
          ? {
              backgroundImage: 'url(/admin-demo-portraits.webp)',
              backgroundPosition:
                ((n % 4) * 100) / 3 + '% ' + Math.floor(n / 4) * 50 + '%',
            }
          : {}),
      }}
    >
      {company ? (
        <Building2 size={20} />
      ) : n === undefined ? (
        name
          .split(' ')
          .map((s) => s[0])
          .join('')
          .slice(0, 2)
          .toUpperCase()
      ) : null}
    </span>
  );
}
export function SearchBox({
  value,
  onChange,
  label = 'Поиск',
}: {
  value: string;
  onChange: (s: string) => void;
  label?: string;
}) {
  return (
    <label className="rd-search">
      <Search size={17} aria-hidden />
      <input
        aria-label={label}
        type="search"
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rd-empty">{children}</div>;
}
export function Sidebar({
  desk,
  collapse,
}: {
  desk: Desk;
  collapse?: () => void;
}) {
  const { view, tab, go, open } = desk;
  const counts: Partial<Record<Tab, number>> = {
    moderation: view.queue.length,
    reports: view.complaints.filter((v) => v.status === 'open').length,
    chat: desk.unreadChats,
  };
  const groups: [string, Tab[]][] = [
    ['Рабочее место', ['overview', 'moderation', 'reports', 'chat']],
    ['Управление', ['users', 'team']],
    ['Финансы', ['leads', 'payments']],
  ];
  const permitted = sections(view.me);
  if (view.owner) groups.push(['Система', ['audit', 'settings']]);
  const row = (t: Tab) => {
    const [title, Icon] = menu[t];
    const n = counts[t];
    return (
      <button
        key={t}
        type="button"
        className={'rd-nav ' + (tab === t ? 'rd-current' : '')}
        aria-current={tab === t ? 'page' : undefined}
        title={title}
        aria-label={title}
        onClick={() => go(t)}
      >
        <Icon aria-hidden size={19} />
        <span>{title}</span>
        {!!n && <b className={t === 'moderation' ? 'rd-red' : ''}>{n}</b>}
      </button>
    );
  };
  return (
    <div className="rd-sidebar">
      {collapse && (
        <div className="rd-mark">
          <img
            src="/raui-logo-sapphire-light.svg"
            alt="РАУИ"
            width="103"
            height="43"
          />
          <button
            className="rd-icon"
            aria-label="Свернуть или раскрыть меню"
            onClick={collapse}
          >
            <PanelLeft size={18} />
          </button>
        </div>
      )}
      <nav aria-label="Разделы кабинета">
        {groups.map(
          ([label, items]) =>
            items.some((t) => permitted.includes(t)) && (
              <div
                className={
                  label === 'Система' ? 'rd-group rd-system' : 'rd-group'
                }
                key={label}
              >
                <div>{label}</div>
                {items.filter((t) => permitted.includes(t)).map(row)}
              </div>
            ),
        )}
      </nav>
      {collapse && (
        <button
          type="button"
          onClick={() => open('profile')}
          className="rd-stamp"
        >
          <span className="rd-localdot" />
          <span>Локальный стенд</span>
          <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  );
}
export function Topbar({ desk, label }: { desk: Desk; label?: string }) {
  const { view, tab, open } = desk;
  return (
    <div className="rd-top">
      <button
        className="rd-icon rd-menu"
        onClick={() => open('navigation')}
        aria-label="Меню"
      >
        <PanelLeft size={20} />
      </button>
      <img
        className="rd-smalllogo"
        src="/raui-logo-sapphire-light.svg"
        alt="РАУИ"
        width="78"
        height="33"
      />
      <div className="rd-bread">
        <ShieldCheck size={18} aria-hidden />{' '}
        {view.me.role === 'admin'
          ? 'Управление порталом'
          : 'Рабочий стол модератора'}
        <ChevronRight size={14} aria-hidden />
        <b>{label ?? menu[tab][0]}</b>
      </div>
      <div className="rd-spacer" />
      <button
        className="rd-finder"
        onClick={() => open('search')}
        aria-label="Поиск по кабинету"
      >
        <Search size={17} aria-hidden />
        <span>Поиск</span>
        <kbd>Ctrl K</kbd>
      </button>
      <button className="rd-profile" onClick={() => open('profile')}>
        <Avatar name={view.me.name} size={36} />
        <span>
          <b>{view.me.name}</b>
          <small>{roleName(view.me.role === 'admin')}</small>
        </span>
        <ChevronsUpDown size={16} aria-hidden />
      </button>
    </div>
  );
}
