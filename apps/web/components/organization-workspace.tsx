'use client';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { api, ApiError } from '../lib/client';
import AgencyMembers from './agency-members';
import s from './partner-desk.module.css';

const OrganizationActivity = dynamic(() => import('./organization-activity'), {
  loading: () => <p role="status">Загружаем статистику…</p>,
});

export type Office = { id: string; name: string; address: string };
type Stats = {
  employees: number;
  agents: number;
  listings: number;
  views: number;
  reveals: number;
};
export default function OrganizationWorkspace({
  id,
  role,
  userId,
  view,
  onOfficeCount,
  kind = 'agency',
  ownerWorkspace = false,
}: {
  ownerWorkspace?: boolean;
  id: string;
  role: string;
  userId: string;
  onOfficeCount: (count: number) => void;
  view: 'home' | 'company' | 'team' | 'analytics';
  kind?: 'agency' | 'developer';
}) {
  const [data, setData] = useState<{ offices: Office[]; stats: Stats } | null>(
      null,
    ),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0),
    [edit, setEdit] = useState<Office | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ offices: Office[]; stats: Stats }>(
      'v1/organizations/' + id + '/workspace',
    )
      .then((r) => {
        if (live) {
          if (!r.stats || !Array.isArray(r.offices))
            throw Error('Invalid workspace');
          setData(r);
          setError('');
        }
      })
      .catch((failure) => {
        if (!live) return;
        setData(null);
        setError(
          failure instanceof ApiError && failure.status === 403
            ? 'Нет доступа к этой компании.'
            : 'Не удалось загрузить данные компании.',
        );
      });
    return () => {
      live = false;
    };
  }, [id, refresh]);
  const manage = role === 'admin' || role === 'owner';
  const developer = kind === 'developer';
  return (
    <section
      aria-label={view === 'team' ? 'Команда компании' : 'Данные компании'}
    >
      {error && (
        <p role="alert">
          {error}{' '}
          <button onClick={() => setRefresh((n) => n + 1)}>Повторить</button>
        </p>
      )}
      {!data && !error && <p role="status">Загружаем данные компании…</p>}
      {data && (view === 'analytics' || view === 'home') && (
        <>
          <h3>
            {developer
              ? 'Показатели объявлений'
              : view === 'analytics'
                ? 'Показатели агентства'
                : 'Сводка по агентству'}
          </h3>
          <div className={s.stats}>
            {[
              ...(!developer ? [[data.stats.agents, 'Риелторы']] : []),
              [data.stats.employees, 'Все сотрудники'],
              [data.stats.listings, 'Объявления'],
            ].map(([n, label]) => (
              <div key={label}>
                <strong>{n}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          {view === 'analytics' && !developer ? (
            <OrganizationActivity key={id} organizationId={id} />
          ) : (
            <>
              <h4>Интерес к объявлениям за 14 дней</h4>
              <dl className={s.activityChart}>
                {(
                  [
                    ['Просмотры', data.stats.views],
                    ['Запросы телефона', data.stats.reveals],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <strong>{value.toLocaleString('ru-RU')}</strong>
                      <span aria-hidden="true" className={s.activityTrack}>
                        <span
                          style={{
                            width:
                              (100 * value) /
                                Math.max(
                                  1,
                                  data.stats.views,
                                  data.stats.reveals,
                                ) +
                              '%',
                          }}
                        />
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </>
      )}
      {data && view === 'company' && (
        <>
          <div className={s.sectionHead}>
            <h3 id="company-offices" tabIndex={-1}>
              Офисы · {data.offices.length}
            </h3>
            {manage && (
              <button
                onClick={() => setEdit({ id: '', name: '', address: '' })}
              >
                Добавить офис
              </button>
            )}
          </div>
          {data.offices.length === 0 && <p>Офисы ещё не добавлены.</p>}
          {data.offices.map((o) => (
            <div key={o.id} className={s.sectionHead}>
              <p>
                <strong>{o.name}</strong>
                <br />
                {o.address}
              </p>
              {manage && (
                <button
                  aria-label={'Редактировать офис ' + o.name}
                  onClick={() => setEdit(o)}
                >
                  Редактировать
                </button>
              )}
            </div>
          ))}
          {edit && manage && (
            <form
              key={edit.id}
              className={s.inlineForm}
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const form = new FormData(e.currentTarget);
                setBusy(true);
                setError('');
                try {
                  const saved = await api<Office>(
                    'v1/organizations/' + id + '/offices',
                    'PATCH',
                    {
                      ...(edit.id && { id: edit.id }),
                      name: form.get('name'),
                      address: form.get('address'),
                    },
                  );
                  const offices = [
                    ...data.offices.filter((o) => o.id !== saved.id),
                    saved,
                  ];
                  setData({ ...data, offices });
                  onOfficeCount(offices.length);
                  setEdit(null);
                } catch {
                  setError(
                    'Не удалось сохранить офис. Проверьте название и адрес.',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Название офиса
                <input
                  name="name"
                  required
                  maxLength={120}
                  defaultValue={edit.name}
                />
              </label>
              <label>
                Адрес офиса
                <input
                  name="address"
                  required
                  minLength={3}
                  maxLength={350}
                  defaultValue={edit.address}
                />
              </label>
              <button disabled={busy}>Сохранить офис</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEdit(null)}
              >
                Отмена
              </button>
            </form>
          )}
        </>
      )}
      {view === 'team' && data && (
        <AgencyMembers
          agencyId={id}
          userId={userId}
          role={role}
          offices={data.offices}
          ownerWorkspace={ownerWorkspace}
          kind={kind}
        />
      )}
    </section>
  );
}
