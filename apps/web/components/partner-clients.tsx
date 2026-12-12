'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/client';
import s from './partner-clients.module.css';

const statuses = {
  new: 'Новая',
  active: 'В работе',
  archived: 'В архиве',
} as const;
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
type Choice = { id: string; title: string; address: string; deal_type: string };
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
        onSubmit={(event) => {
          event.preventDefault();
          setListing('');
          setSearch(query.trim());
        }}
      >
        <label>
          Поиск своего объекта
          <input
            value={query}
            maxLength={200}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button disabled={pending}>Найти объект</button>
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
          <label>
            Свой объект
            <select
              required
              value={listing}
              onChange={(e) => setListing(e.target.value)}
            >
              <option value="">Выберите объект</option>
              {choices.rows.map((item) => (
                <option key={item.id} value={item.id}>
                  {[item.address, item.title, deal(item.deal_type)]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </select>
          </label>
          {choices.state === 'loading' && (
            <p role="status">Загружаем объекты…</p>
          )}
          {choices.state === 'error' && (
            <button type="button" onClick={choices.retry}>
              Повторить загрузку объектов
            </button>
          )}
          {choices.state === 'ready' && !choices.rows.length && (
            <p>
              {search
                ? 'Объекты по этому запросу не найдены.'
                : 'У вас пока нет своих объявлений.'}
            </p>
          )}
          {choices.cursor && choices.state === 'ready' && (
            <button type="button" onClick={() => choices.load(choices.cursor!)}>
              Показать ещё объекты
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          <div className={s.actions}>
            <button disabled={!listing || !name.trim()}>Сохранить</button>
            <button type="button" onClick={onCancel}>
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
  useEffect(() => {
    if (profile) heading.current?.focus();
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
          className={s.back}
          disabled={pending}
          onClick={() => open(null)}
        >
          ← К списку клиентов
        </button>
      )}
      <h2 ref={heading} tabIndex={-1}>
        {profile ? profile.name : 'Список клиентов'}
      </h2>
      {!profile && (
        <>
          <form
            className={s.search}
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
            }}
          >
            <label>
              Поиск по ФИО или адресу
              <input
                type="search"
                maxLength={200}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button disabled={pending}>Найти</button>
          </form>
          <div className={s.actions} role="group" aria-label="Статус работы">
            {(
              [
                ['', 'Все'],
                ['new', 'Новые'],
                ['active', 'В работе'],
                ['archived', 'Архив'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                disabled={pending}
                aria-pressed={status === key}
                onClick={() => setStatus(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      {!adding ? (
        <button
          className={s.addButton}
          disabled={pending}
          onClick={() => {
            setAdding(true);
            setError('');
            setNotice('');
          }}
        >
          {profile ? 'Добавить объект' : 'Добавить клиента'}
        </button>
      ) : (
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
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {work.state === 'loading' && <p role="status">Загружаем обращения…</p>}
      {work.state === 'error' && (
        <div>
          <p role="alert">Не удалось загрузить обращения.</p>
          <button onClick={work.retry}>Повторить загрузку</button>
        </div>
      )}
      {work.state === 'ready' && !work.rows.length && (
        <p>
          {profile
            ? 'Доступных объектов пока нет.'
            : search || status
              ? 'Обращения по этим условиям не найдены.'
              : 'Здесь появятся вопросы по вашим объявлениям. Клиента можно добавить вручную.'}
        </p>
      )}
      <div className={s.cards}>
        {work.rows.map((row) => (
          <article key={row.id} className={s.card}>
            {!profile && (
              <h3>
                <button
                  disabled={pending}
                  className={s.name}
                  onClick={() =>
                    open({ id: row.profile_id, name: row.display_name })
                  }
                >
                  {row.display_name}
                </button>
              </h3>
            )}
            <strong>
              {row.address || row.listing_title || 'Объект недоступен'}
            </strong>
            {row.address && row.listing_title && (
              <span>{row.listing_title}</span>
            )}
            {deal(row.deal_type) && <span>{deal(row.deal_type)}</span>}
            <span>{statuses[row.status]}</span>
            <div className={s.actions}>
              {row.listing_id && (
                <Link
                  href={
                    '/account/listings?listing=' +
                    encodeURIComponent(row.listing_id)
                  }
                >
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
                  Открыть переписку
                </Link>
              )}
            </div>
            <div className={s.actions}>
              {row.status !== 'active' && (
                <button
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
                  disabled={busy}
                  onClick={() => void change(row, 'archived')}
                >
                  В архив
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {work.cursor && work.state === 'ready' && (
        <button onClick={() => work.load(work.cursor!)}>Показать ещё</button>
      )}
    </section>
  );
}
