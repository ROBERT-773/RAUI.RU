import { useEffect, useId, useState } from 'react';
import { api, ApiError } from '../lib/client';
import styles from './feed-run-comparison.module.css';

const changes = {
  missing: { filter: 'Пропали из файла', label: 'Отсутствует в файле' },
  added: { filter: 'Добавились в файл', label: 'Добавилось в файл' },
  returned: { filter: 'Вернулись в файл', label: 'Вернулось в файл' },
  price_changed: { filter: 'Изменилась цена', label: 'Изменилась цена' },
} as const;
type Kind = keyof typeof changes;
type Filter = Kind | '';
type Row = {
  kind: Kind;
  externalReference: string;
  title: string | null;
  previousPrice: number | null;
  currentPrice: number | null;
};
const unavailableReasons = {
  no_previous_run: 'Предыдущей успешной загрузки по этой ссылке ещё нет.',
  incomplete_history: 'В истории загрузок недостаточно данных для сравнения.',
  run_not_eligible: 'Для этого импорта сравнение недоступно.',
};
type Page =
  | {
      status: 'available';
      counts: Record<Kind, number>;
      items: Row[];
      nextCursor: string | null;
    }
  | {
      status: 'unavailable';
      reason: keyof typeof unavailableReasons;
    };

const rubles = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function ComparisonPanel({ path, id }: { path: string; id: string }) {
  const [filter, setFilter] = useState<Filter>('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    const query = new URLSearchParams({ limit: '20' });
    if (filter) query.set('kind', filter);
    if (cursor !== null) query.set('after', cursor);
    api<Page>(path + '/comparison?' + query.toString())
      .then((result) => {
        if (!current) return;
        setPage((old) =>
          cursor !== null &&
          old?.status === 'available' &&
          result.status === 'available'
            ? { ...result, items: [...old.items, ...result.items] }
            : result,
        );
      })
      .catch((failure: unknown) => {
        if (!current) return;
        if (
          failure instanceof ApiError &&
          [401, 403, 404].includes(failure.status)
        ) {
          setPage(undefined);
          setError('Доступ к сравнению загрузок закрыт.');
        } else {
          setError('Не удалось загрузить сравнение.');
        }
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [path, filter, cursor, attempt]);

  const ready = page?.status === 'available' ? page : undefined;
  const total = ready
    ? Object.values(ready.counts).reduce((sum, value) => sum + value, 0)
    : 0;
  const matches = ready && filter ? ready.counts[filter] : total;
  return (
    <section id={id} aria-label="Сравнение загрузок" className={styles.panel}>
      {page?.status === 'unavailable' && (
        <p role="status">{unavailableReasons[page.reason]}</p>
      )}
      {ready && (
        <>
          {total > 0 && (
            <label className={styles.filter}>
              Показать изменения
              <select
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value as Filter);
                  setCursor(null);
                  setPage({ ...ready, items: [], nextCursor: null });
                  setError('');
                  setBusy(true);
                }}
              >
                <option value="">Все изменения</option>
                {(Object.keys(changes) as Kind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {changes[kind].filter} ({ready.counts[kind]})
                  </option>
                ))}
              </select>
            </label>
          )}
          {!busy && !error && (
            <p role="status">
              {matches
                ? `Показано ${ready.items.length} из ${matches}.`
                : filter
                  ? 'Изменений этого типа нет.'
                  : 'Между этими загрузками различий нет.'}
            </p>
          )}
          {ready.items.length > 0 && (
            <ul className={styles.rows}>
              {ready.items.map((row) => (
                <li key={row.externalReference}>
                  {row.title && <strong>{row.title}</strong>}
                  <span>ID в выгрузке — {row.externalReference}</span>
                  <span className={styles.change}>
                    {changes[row.kind].label}
                  </span>
                  {row.previousPrice !== null && (
                    <span>
                      Прежняя цена — {rubles.format(row.previousPrice)}
                    </span>
                  )}
                  {row.currentPrice !== null && (
                    <span>
                      Цена в этом файле — {rubles.format(row.currentPrice)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!!ready.counts.missing && (!filter || filter === 'missing') && (
            <p>При пропуске строки в XML портал сохраняет статус объявления.</p>
          )}
          {ready.nextCursor !== null && !error && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setCursor(ready.nextCursor);
              }}
            >
              Показать ещё
            </button>
          )}
        </>
      )}
      {busy && <p role="status">Загружаем сравнение…</p>}
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setBusy(true);
              setError('');
              if (!page) setCursor(null);
              setAttempt((value) => value + 1);
            }}
          >
            Повторить
          </button>
        </div>
      )}
    </section>
  );
}

export default function FeedRunComparison({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? 'Скрыть сравнение' : 'Сравнить с предыдущей загрузкой'}
      </button>
      {open && <ComparisonPanel path={path} id={id} />}
    </>
  );
}
