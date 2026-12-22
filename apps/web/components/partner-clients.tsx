'use client';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ListFilter,
  MessageSquare,
  Plus,
  Search,
  UsersRound,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/client';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { Drawer } from './ui/drawer';
import s from './partner-clients.module.css';

const statuses = {
  new: 'Новая',
  active: 'В работе',
  archived: 'В архиве',
} as const;
const statusFilters = [
  ['', 'Все'],
  ['new', 'Новые'],
  ['active', 'В работе'],
  ['archived', 'Архив'],
] as const;
type Status = keyof typeof statuses;
type Work = {
  id: string;
  profile_id: string;
  display_name: string;
  version: number;
  status: Status;
  listing_id: string | null;
  listing_title: string | null;
  address: string | null;
  deal_type: string | null;
  thread_id: string | null;
};
type Profile = { id: string; name: string };
type Choice = {
  id: string;
  title: string;
  address: string;
  deal_type: string;
  price?: number | string | null;
};
type Page<T> = { items: T[]; cursor: string | null };

function usePage<T extends { id: string }>(path: string) {
  const [request, setRequest] = useState({ path, after: '' });
  const [data, setData] = useState<Page<T> & { path: string }>({
    path: '',
    items: [],
    cursor: null,
  });
  const [settled, setSettled] = useState<{
    path: string;
    request: typeof request;
    state: 'ready' | 'error';
  }>();
  const state =
    settled?.path === path && settled.request === request
      ? settled.state
      : 'loading';
  useEffect(() => {
    let live = true;
    const after = request.path === path ? request.after : '';
    const url =
      path +
      (after
        ? (path.includes('?') ? '&' : '?') +
          'after=' +
          encodeURIComponent(after)
        : '');
    api<Page<T>>(url)
      .then((result) => {
        if (!live) return;
        setData((previous) => {
          const old = after && previous.path === path ? previous.items : [];
          const items = [
            ...new Map(
              [...old, ...result.items].map((item) => [item.id, item]),
            ).values(),
          ];
          return { path, items, cursor: result.cursor };
        });
        setSettled({ path, request, state: 'ready' });
      })
      .catch(() => {
        if (live) setSettled({ path, request, state: 'error' });
      });
    return () => {
      live = false;
    };
  }, [path, request]);
  return {
    rows: data.path === path ? data.items : [],
    cursor: data.path === path ? data.cursor : null,
    state,
    load: (after = '') => setRequest({ path, after }),
    retry: () =>
      setRequest({ path, after: request.path === path ? request.after : '' }),
  };
}
function deal(kind: string | null) {
  if (kind === 'sale') return 'Продажа';
  if (kind === 'long_rent' || kind === 'short_rent') return 'Аренда';
  return '';
}
function withQuery(path: string, values: Record<string, string>) {
  const params = new URLSearchParams(
    Object.entries(values).filter(([, value]) => value),
  );
  return params.size ? path + '?' + params.toString() : path;
}

function clientInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toLocaleUpperCase('ru-RU');
}

function AddClientObject({
  profile,
  onSaved,
  onCancel,
}: {
  profile: Profile | null;
  onSaved: (profile: Profile) => void;
  onCancel: () => void;
}) {
  const [profileId] = useState(() => profile?.id ?? crypto.randomUUID());
  const [name, setName] = useState(profile?.name ?? '');
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState('');
  const choices = usePage<Choice>(
    withQuery('v1/account/clients/listings', { q: search }),
  );
  const [listing, setListing] = useState(''),
    [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving.current || !listing || !name.trim()) return;
    saving.current = true;
    setPending(true);
    setError('');
    try {
      const saved = await api<{ profileId: string }>(
        'v1/account/clients/work',
        'POST',
        {
          profileId,
          ...(profile ? {} : { name: name.trim() }),
          listingId: listing,
        },
      );
      if (mounted.current) onSaved({ id: saved.profileId, name: name.trim() });
    } catch (failure) {
      if (mounted.current)
        setError(
          failure instanceof Error
            ? failure.message
            : 'Не удалось сохранить клиента.',
        );
    } finally {
      saving.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return (
    <section
      className={s.add}
      aria-label={profile ? 'Добавить объект клиенту' : 'Добавить клиента'}
    >
      <h3>{profile ? 'Добавить объект клиенту' : 'Добавить клиента'}</h3>
      <form
        className={s.search}
        onSubmit={(event) => {
          event.preventDefault();
          setListing('');
          setSearch(query.trim());
        }}
      >
        <label>
          Поиск своего объекта
          <span className={s.searchInput}>
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              maxLength={200}
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
        </label>
        <button className={s.secondary} disabled={pending}>
          Найти объект
        </button>
      </form>
      <form onSubmit={(e) => void save(e)}>
        <fieldset disabled={pending}>
          {!profile && (
            <label>
              ФИО клиента
              <input
                autoComplete="off"
                required
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {choices.rows.length > 0 && (
            <fieldset>
              <legend>Свой объект</legend>
              <div className={s.choices}>
                {choices.rows.map((item) => (
                  <label key={item.id}>
                    <input
                      type="radio"
                      name="client-listing"
                      required
                      value={item.id}
                      checked={listing === item.id}
                      onChange={() => setListing(item.id)}
                    />
                    <span>
                      <strong>
                        {dealLabel(item.deal_type)} ·{' '}
                        {item.price != null &&
                        Number.isFinite(Number(item.price)) &&
                        Number(item.price) > 0
                          ? formatListingPrice(item.price, item.deal_type)
                          : 'Цена не указана'}
                      </strong>
                      {item.address || item.title}
                      {item.address && item.address !== item.title && (
                        <small>{item.title}</small>
                      )}
                      <small>ID {item.id}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {choices.state === 'loading' && (
            <p role="status" className={s.muted}>
              Загружаем объекты…
            </p>
          )}
          {choices.state === 'error' && (
            <button
              type="button"
              className={s.secondary}
              onClick={choices.retry}
            >
              Повторить загрузку объектов
            </button>
          )}
          {choices.state === 'ready' && !choices.rows.length && (
            <p className={s.muted}>
              {search
                ? 'Объекты по этому запросу не найдены.'
                : 'У вас пока нет своих объявлений.'}
            </p>
          )}
          {choices.cursor && choices.state === 'ready' && (
            <button
              type="button"
              className={s.secondary}
              onClick={() => choices.load(choices.cursor!)}
            >
              Показать ещё объекты
            </button>
          )}
          {error && (
            <p role="alert" className={s.error}>
              {error}
            </p>
          )}
          <div className={s.formActions}>
            <button className={s.primary} disabled={!listing || !name.trim()}>
              Сохранить
            </button>
            <button type="button" className={s.secondary} onClick={onCancel}>
              Отмена
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

export default function PartnerClients() {
  const [profile, setProfile] = useState<Profile | null>(null),
    [adding, setAdding] = useState(false);
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const work = usePage<Work>(
    withQuery(
      'v1/account/clients/work',
      profile ? { profile: profile.id } : { q: search, status },
    ),
  );
  const [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const saving = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const selectedFilter = useRef<HTMLButtonElement>(null);
  const wasInProfile = useRef(false);
  useEffect(() => {
    if (profile || wasInProfile.current) heading.current?.focus();
    wasInProfile.current = Boolean(profile);
  }, [profile]);
  function open(client: Profile | null) {
    setAdding(false);
    setError('');
    setNotice('');
    setProfile(client);
  }
  async function change(row: Work, next: Status) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await api(
        'v1/account/clients/work/' + encodeURIComponent(row.id),
        'PATCH',
        { status: next, version: row.version },
      );
      setNotice('Статус работы по объекту сохранён.');
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 409
          ? 'Статус изменился. Проверьте обновлённые данные.'
          : failure instanceof Error
            ? failure.message
            : 'Не удалось изменить статус.',
      );
    } finally {
      work.load();
      saving.current = false;
      setPending(false);
    }
  }
  const busy = pending || work.state === 'loading';
  return (
    <section
      className={s.clients}
      aria-label={profile ? 'Карточка клиента' : 'Клиенты и объекты'}
    >
      {profile && (
        <button
          type="button"
          className={s.back}
          disabled={pending}
          onClick={() => open(null)}
        >
          <ArrowLeft size={17} aria-hidden="true" />К списку клиентов
        </button>
      )}
      <div className={s.header}>
        <h2 ref={heading} tabIndex={-1}>
          {profile ? profile.name : 'Список клиентов'}
        </h2>
        {!adding && (
          <button
            type="button"
            className={s.primary}
            disabled={pending}
            onClick={() => {
              setAdding(true);
              setError('');
              setNotice('');
            }}
          >
            <Plus size={19} aria-hidden="true" />
            {profile ? 'Добавить объект' : 'Добавить клиента'}
          </button>
        )}
      </div>
      {!profile && (
        <div className={s.toolbar}>
          <form
            className={s.search}
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
            }}
          >
            <label>
              Поиск по ФИО или адресу
              <span className={s.searchInput}>
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  maxLength={200}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </span>
            </label>
            <button className={s.secondary} disabled={pending}>
              Найти
            </button>
          </form>
          <div className={s.filters} role="group" aria-label="Статус работы">
            {statusFilters.map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={pending}
                aria-pressed={status === key}
                onClick={() => setStatus(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={s.filterControl}>
            <button
              type="button"
              ref={filterTrigger}
              className={s.secondary}
              aria-haspopup="dialog"
              aria-expanded={filtersOpen}
              disabled={pending}
              onClick={() => setFiltersOpen(true)}
            >
              <ListFilter size={17} aria-hidden="true" />
              Фильтры
            </button>
            {status && <span>{statuses[status]}</span>}
          </div>
          <Drawer
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            returnFocus={filterTrigger}
            initialFocus={selectedFilter}
            appearance="navy"
            title="Фильтры клиентов"
            description="Выберите статус работы"
          >
            <div
              className={s.sheetOptions}
              role="group"
              aria-label="Статус работы"
            >
              {statusFilters.map(([key, label]) => (
                <button
                  type="button"
                  className={s.sheetOption}
                  key={key}
                  ref={key === status ? selectedFilter : undefined}
                  aria-pressed={key === status}
                  onClick={() => {
                    setStatus(key);
                    setFiltersOpen(false);
                  }}
                >
                  {label}
                  {key === status && <Check size={18} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </Drawer>
        </div>
      )}
      {adding && (
        <AddClientObject
          key={profile?.id ?? 'new'}
          profile={profile}
          onCancel={() => setAdding(false)}
          onSaved={(saved) => {
            open(saved);
            work.load();
            setNotice('Объект добавлен в карточку клиента.');
          }}
        />
      )}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={s.notice}>
          {notice}
        </p>
      )}
      {work.state === 'loading' &&
        (work.rows.length ? (
          <p role="status" className={s.muted}>
            Загружаем обращения…
          </p>
        ) : (
          <div role="status" className={s.loading}>
            <span className={s.screenReader}>Загружаем обращения…</span>
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            <span aria-hidden="true" />
          </div>
        ))}
      {work.state === 'error' && (
        <div className={s.loadError}>
          <p role="alert">Не удалось загрузить обращения.</p>
          <button type="button" className={s.secondary} onClick={work.retry}>
            Повторить загрузку
          </button>
        </div>
      )}
      {work.state === 'ready' && !work.rows.length && (
        <div className={s.empty}>
          <span aria-hidden="true" className={s.emptyIcon}>
            <UsersRound size={25} strokeWidth={1.7} />
          </span>
          <p>
            {profile
              ? 'Доступных объектов пока нет.'
              : search || status
                ? 'Обращения по этим условиям не найдены.'
                : 'Здесь появятся вопросы по вашим объявлениям. Клиента можно добавить вручную.'}
          </p>
        </div>
      )}
      {work.rows.length > 0 && (
        <div className={s.tableShell}>
          <table
            className={s.table}
            role="table"
            aria-label={profile ? 'Объекты клиента' : 'Клиенты и объекты'}
          >
            <thead role="rowgroup">
              <tr role="row">
                {!profile && (
                  <th
                    className={s.clientColumn}
                    scope="col"
                    role="columnheader"
                  >
                    Клиент
                  </th>
                )}
                <th scope="col" role="columnheader">
                  Объект
                </th>
                <th className={s.statusColumn} scope="col" role="columnheader">
                  Статус
                </th>
                <th className={s.actionColumn} scope="col" role="columnheader">
                  Действия
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {work.rows.map((row) => {
                const dealName = deal(row.deal_type);
                const ObjectCell = profile ? 'th' : 'td';
                return (
                  <tr key={row.id} role="row">
                    {!profile && (
                      <th scope="row" role="rowheader" className={s.clientCell}>
                        <button
                          type="button"
                          disabled={pending}
                          className={s.name}
                          onClick={() =>
                            open({ id: row.profile_id, name: row.display_name })
                          }
                        >
                          <span className={s.avatar} aria-hidden="true">
                            {clientInitials(row.display_name)}
                          </span>
                          <span>{row.display_name}</span>
                        </button>
                      </th>
                    )}
                    <ObjectCell
                      scope={profile ? 'row' : undefined}
                      role={profile ? 'rowheader' : 'cell'}
                      className={s.objectCell}
                      data-label={profile ? undefined : 'Объект'}
                    >
                      <strong>
                        {row.address ||
                          row.listing_title ||
                          'Объект недоступен'}
                      </strong>
                      {row.address && row.listing_title && (
                        <span>{row.listing_title}</span>
                      )}
                      {dealName && <span>{dealName}</span>}
                    </ObjectCell>
                    <td role="cell" data-label="Статус">
                      <span className={s.status} data-status={row.status}>
                        {statuses[row.status]}
                      </span>
                    </td>
                    <td role="cell" data-label="Действия">
                      <div className={s.rowActions}>
                        {(row.listing_id || row.thread_id) && (
                          <div className={s.links}>
                            {row.listing_id && (
                              <Link
                                href={
                                  '/account/listings?listing=' +
                                  encodeURIComponent(row.listing_id)
                                }
                              >
                                <ArrowUpRight size={16} aria-hidden="true" />
                                Открыть объект
                              </Link>
                            )}
                            {row.thread_id && (
                              <Link
                                href={
                                  '/account?tab=messages&thread=' +
                                  encodeURIComponent(row.thread_id)
                                }
                              >
                                <MessageSquare size={15} aria-hidden="true" />
                                Открыть переписку
                              </Link>
                            )}
                          </div>
                        )}
                        <div className={s.workActions}>
                          {row.status !== 'active' && (
                            <button
                              type="button"
                              className={s.secondary}
                              disabled={busy}
                              onClick={() => void change(row, 'active')}
                            >
                              {row.status === 'archived'
                                ? 'Вернуть в работу'
                                : 'Взять в работу'}
                            </button>
                          )}
                          {row.status !== 'archived' && (
                            <button
                              type="button"
                              className={s.archive}
                              disabled={busy}
                              onClick={() => void change(row, 'archived')}
                            >
                              В архив
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {work.cursor && work.state === 'ready' && (
        <div className={s.pagination}>
          <button
            type="button"
            className={s.secondary}
            onClick={() => work.load(work.cursor!)}
          >
            Показать ещё
            <ArrowDown size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
