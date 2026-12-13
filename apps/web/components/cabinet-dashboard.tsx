'use client';

import {
  ArrowUpRight,
  Building2,
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardList,
  MapPin,
  MessageCircle,
  Plus,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useId, useRef, useState, type ReactNode } from 'react';
import type { CabinetDashboardDay } from './cabinet-dashboard-charts';
import { Drawer } from './ui/drawer';
import {
  useCabinetDashboard,
  useCabinetDrawerData,
  type CabinetClient,
  type CabinetEmployee,
  type CabinetInventory,
  type CabinetOffice,
  type DashboardResource,
} from './use-cabinet-dashboard';
import styles from './cabinet-dashboard.module.css';

const CabinetDashboardCharts = dynamic(
  () =>
    import('./cabinet-dashboard-charts').then((m) => m.CabinetDashboardCharts),
  { loading: () => <p role="status">Загружаем графики…</p> },
);

type DrawerKind = 'offices' | 'employees';
type DashboardRole = 'agency' | 'agent' | 'owner';
type DashboardProps = {
  role: DashboardRole;
  canPost: boolean;
  inventory: DashboardResource<CabinetInventory>;
  series: DashboardResource<CabinetDashboardDay[]>;
  clients: DashboardResource<CabinetClient[]>;
  offices: DashboardResource<CabinetOffice[]>;
  employees: DashboardResource<CabinetEmployee[]>;
  organizationId?: string | undefined;
  organizationName?: string | undefined;
  teamAvailable?: boolean;
  requestDrawer?: (kind: DrawerKind) => void;
};

const counts = new Intl.NumberFormat('ru-RU');
const inventoryLinks = [
  { key: 'active', label: 'Активные', filter: 'published' },
  { key: 'drafts', label: 'Черновики', filter: 'draft' },
  { key: 'attention', label: 'Ждут действий', filter: 'needs_action' },
] as const;
const drawerSettings = {
  offices: {
    title: 'Офисы',
    loading: 'Загружаем офисы…',
    error: 'Не удалось загрузить офисы.',
    empty: 'Офисы пока не добавлены.',
    href: '/account?section=company#company-offices',
    manage: 'Открыть настройки офисов',
    icon: Building2,
  },
  employees: {
    title: 'Сотрудники',
    loading: 'Загружаем сотрудников…',
    error: 'Не удалось загрузить сотрудников.',
    empty: 'В списке пока нет сотрудников.',
    href: '/account?section=team',
    manage: 'Открыть управление командой',
    icon: UsersRound,
  },
};

function Resource<T>({
  resource,
  loading,
  error,
  children,
}: {
  resource: DashboardResource<T>;
  loading: string;
  error: string;
  children: (data: T) => ReactNode;
}) {
  switch (resource.state) {
    case 'ready':
      return children(resource.data);
    case 'loading':
      return (
        <div className={styles.feedback} role="status">
          <span className={styles.skeleton} aria-hidden="true" />
          {loading}
        </div>
      );
    case 'error':
      return (
        <div className={styles.feedback}>
          <span role="status">{error}</span>
          <button
            type="button"
            className={styles.retry}
            onClick={resource.retry}
          >
            Повторить загрузку
          </button>
        </div>
      );
    case 'unavailable':
      return <p className={styles.feedback}>{resource.message}</p>;
  }
}

function DashboardLink({
  href,
  label,
  icon: Icon,
  primary,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={primary ? styles.primaryAction : styles.action}
    >
      <Icon aria-hidden="true" size={18} />
      {label}
      {!primary && (
        <ChevronRight
          className={styles.actionArrow}
          aria-hidden="true"
          size={17}
        />
      )}
    </Link>
  );
}

function ClientList({ clients }: { clients: CabinetClient[] }) {
  if (!clients.length)
    return (
      <div className={styles.empty}>
        <MessageCircle aria-hidden="true" size={21} />
        <p>Новых обращений пока нет.</p>
        <Link href="/account?section=clients">Открыть список клиентов</Link>
      </div>
    );
  return (
    <ul className={styles.rows}>
      {clients.map(({ id, name, listing }) => (
        <li key={id} className={styles.row}>
          <span className={styles.avatar} aria-hidden="true">
            {name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0])
              .join('')
              .toLocaleUpperCase('ru-RU')}
          </span>
          <div className={styles.rowText}>
            <strong>{name}</strong>
            {listing && <span>{listing}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function OfficeList({ offices }: { offices: CabinetOffice[] }) {
  return (
    <ul className={styles.rows}>
      {offices.map(({ id, name, address, meta }) => (
        <li key={id} className={styles.row}>
          <span className={styles.avatar}>
            <MapPin aria-hidden="true" size={18} />
          </span>
          <div className={styles.rowText}>
            <strong>{name}</strong>
            {address && <span>{address}</span>}
            {meta && <span>{meta}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function EmployeeList({ employees }: { employees: CabinetEmployee[] }) {
  return (
    <ul className={styles.rows}>
      {employees.map(({ id, name, role, status }) => (
        <li key={id} className={styles.row}>
          <span className={styles.avatar}>
            <UserRound aria-hidden="true" size={18} />
          </span>
          <div className={styles.rowText}>
            <strong>{name}</strong>
            <span>{role}</span>
          </div>
          <span className={styles.status}>{status}</span>
        </li>
      ))}
    </ul>
  );
}

export function CabinetDashboard({
  role,
  canPost,
  inventory,
  series,
  clients,
  offices,
  employees,
  organizationId,
  organizationName,
  teamAvailable = role === 'agency',
  requestDrawer,
}: DashboardProps) {
  const id = useId();
  const [drawer, selectDrawer] = useState<DrawerKind | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const officesTrigger = useRef<HTMLButtonElement>(null);
  const employeesTrigger = useRef<HTMLButtonElement>(null);
  const settings = drawer ? drawerSettings[drawer] : null;
  const listingHref =
    role === 'agency' && organizationId
      ? `/account/listings/new?agency=${encodeURIComponent(organizationId)}`
      : '/account/listings/new';

  function showDrawer(kind: DrawerKind) {
    requestDrawer?.(kind);
    selectDrawer(kind);
    setDrawerOpen(true);
  }

  return (
    <div className={styles.dashboard} data-cabinet-dashboard>
      <section
        className={`${styles.tile} ${styles.inventory}`}
        aria-labelledby={`${id}-inventory`}
      >
        <div className={styles.tileHeader}>
          <h2 id={`${id}-inventory`}>
            <ClipboardList
              className={styles.sectionMark}
              data-cabinet-tone="listings"
              size={18}
              aria-hidden="true"
            />
            Мои объявления
          </h2>
          <Link className={styles.tileLink} href="/account/listings">
            {role === 'agent' ? 'Перейти к объектам' : 'Все объявления'}
            <ArrowUpRight aria-hidden="true" size={16} />
          </Link>
        </div>
        <Resource
          resource={inventory}
          loading="Загружаем объявления…"
          error="Не удалось загрузить счётчики объявлений."
        >
          {(data) => (
            <ul className={styles.inventoryCounts}>
              {inventoryLinks.map(({ key, label, filter }) => (
                <li key={key}>
                  <Link href={`/account/listings?status=${filter}`}>
                    <strong>{counts.format(data[key])}</strong>
                    <span>{label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Resource>
      </section>

      <section
        className={`${styles.tile} ${styles.quick}`}
        aria-labelledby={`${id}-actions`}
      >
        <div className={styles.tileHeader}>
          <h2 id={`${id}-actions`}>Быстрые действия</h2>
        </div>
        <div className={styles.quickLinks}>
          <DashboardLink
            href={canPost ? listingHref : '/account?section=contacts'}
            label={canPost ? 'Новое объявление' : 'Подтвердить контакты'}
            icon={canPost ? Plus : UserRound}
            primary
          />
          {teamAvailable ? (
            (['offices', 'employees'] as const).map((kind) => {
              const { title, icon: Icon } = drawerSettings[kind];
              return (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={drawer === kind && drawerOpen}
                  className={styles.action}
                  key={kind}
                  ref={kind === 'offices' ? officesTrigger : employeesTrigger}
                  onClick={() => showDrawer(kind)}
                >
                  <Icon
                    className={styles.sectionMark}
                    data-cabinet-tone={kind === 'offices' ? 'company' : 'team'}
                    aria-hidden="true"
                    size={18}
                  />
                  {title}
                  <ChevronRight
                    className={styles.actionArrow}
                    aria-hidden="true"
                    size={17}
                  />
                </button>
              );
            })
          ) : (
            <>
              {role !== 'owner' && (
                <DashboardLink
                  href="/account?section=clients"
                  label="Открыть обращения"
                  icon={MessageCircle}
                />
              )}
              <DashboardLink
                href={
                  role === 'agent'
                    ? '/account?section=card'
                    : '/account?section=contacts'
                }
                label={
                  role === 'agent'
                    ? 'Редактировать карточку'
                    : 'Профиль и контакты'
                }
                icon={ClipboardList}
              />
            </>
          )}
        </div>
      </section>

      <section
        className={`${styles.tile} ${styles.analytics}`}
        aria-labelledby={`${id}-analytics`}
      >
        <div className={styles.tileHeader}>
          <h2 id={`${id}-analytics`}>
            <ChartNoAxesCombined
              className={styles.sectionMark}
              data-cabinet-tone="analytics"
              size={18}
              aria-hidden="true"
            />
            Аналитика
          </h2>
          <Link className={styles.tileLink} href="/account?section=analytics">
            Подробный отчёт <ArrowUpRight aria-hidden="true" size={16} />
          </Link>
        </div>
        {organizationName && (
          <p className={styles.caption}>{organizationName}</p>
        )}
        <Resource
          resource={series}
          loading="Загружаем аналитику…"
          error="Не удалось загрузить аналитику."
        >
          {(data) => <CabinetDashboardCharts series={data} />}
        </Resource>
      </section>

      {role !== 'owner' && (
        <section className={styles.tile} aria-labelledby={`${id}-clients`}>
          <div className={styles.tileHeader}>
            <h2 id={`${id}-clients`}>
              <UsersRound
                className={styles.sectionMark}
                data-cabinet-tone="clients"
                size={18}
                aria-hidden="true"
              />
              Новые клиенты
            </h2>
            <Link className={styles.tileLink} href="/account?section=clients">
              Все клиенты <ArrowUpRight aria-hidden="true" size={16} />
            </Link>
          </div>
          <Resource
            resource={clients}
            loading="Загружаем обращения…"
            error="Не удалось загрузить обращения."
          >
            {(data) => <ClientList clients={data} />}
          </Resource>
        </section>
      )}

      {settings && (
        <Drawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          appearance="navy"
          title={settings.title}
          description={organizationName}
          returnFocus={drawer === 'offices' ? officesTrigger : employeesTrigger}
          footer={
            <Link className={styles.primaryAction} href={settings.href}>
              {settings.manage} <ArrowUpRight aria-hidden="true" size={17} />
            </Link>
          }
        >
          <div className={styles.drawerDetails}>
            {drawer === 'offices' ? (
              <Resource
                resource={offices}
                loading={settings.loading}
                error={settings.error}
              >
                {(data) =>
                  data.length ? (
                    <OfficeList offices={data} />
                  ) : (
                    <p className={styles.feedback}>{settings.empty}</p>
                  )
                }
              </Resource>
            ) : (
              <Resource
                resource={employees}
                loading={settings.loading}
                error={settings.error}
              >
                {(data) =>
                  data.length ? (
                    <EmployeeList employees={data} />
                  ) : (
                    <p className={styles.feedback}>{settings.empty}</p>
                  )
                }
              </Resource>
            )}
          </div>
        </Drawer>
      )}
    </div>
  );
}

export function AccountDashboard({
  role,
  canPost,
  userId,
  organization,
}: {
  role: DashboardRole;
  canPost: boolean;
  userId: string;
  organization?: DashboardResource<{ id: string; name: string }> | undefined;
}) {
  const [kind, requestDrawer] = useState<DrawerKind | null>(null);
  const data = useCabinetDashboard({ role, userId, organization });
  const lists = useCabinetDrawerData({
    kind,
    organizationId: data.organizationId,
    userId,
  });
  return (
    <CabinetDashboard
      role={role}
      canPost={canPost}
      {...data}
      {...lists}
      requestDrawer={requestDrawer}
    />
  );
}
