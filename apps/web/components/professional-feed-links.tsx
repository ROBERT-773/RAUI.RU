'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import styles from './professional-feed-links.module.css';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../lib/client';
import FeedRunReport, { feedProviders as sources } from './feed-run-report';
type Provider = keyof typeof sources;
type Source = {
  id: string;
  provider: Provider;
  host: string;
  name?: string | null;
  active: boolean;
  trusted: boolean;
  lastRunId: string | null;
  lastApplyRunId: string | null;
  nextRunAt?: string | null;
  lastSuccessAt?: string | null;
};
type Submitted = {
  feed: Omit<Source, 'lastRunId'>;
  preview: { runId: string };
};

const runTime = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
});
function SourceRow({
  base,
  provider,
  saved,
  onDenied,
  reportsOnly = false,
}: {
  base: string;
  provider: Provider;
  saved: Source | undefined;
  onDenied: (status: number) => void;
  reportsOnly?: boolean;
}) {
  const label = sources[provider];
  const inputId = useId();
  const [source, setSource] = useState(saved);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<{ url: string; key: string } | null>(null);
  const submitting = useRef(false);
  async function refreshReports() {
    if (submitting.current) return;
    submitting.current = true;
    setRefreshing(true);
    setError('');
    try {
      const links = await api<Source[]>(base + '/links');
      setSource(links.find((row) => row.provider === provider));
    } catch (failure) {
      if (failure instanceof ApiError && [401, 403].includes(failure.status)) {
        onDenied(failure.status);
      } else setError('Не удалось обновить отчёты. Попробуйте ещё раз.');
    } finally {
      submitting.current = false;
      setRefreshing(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const value = url.trim();
    if (value) {
      try {
        const candidate = new URL(value);
        if (
          candidate.protocol !== 'https:' ||
          candidate.username ||
          candidate.password ||
          candidate.hash
        )
          throw new Error();
      } catch {
        setError(
          'Введите HTTPS-ссылку на XML-файл без логина, пароля и фрагмента после знака #.',
        );
        return;
      }
    } else if (!source) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    if (request.current?.url !== value)
      request.current = { url: value, key: crypto.randomUUID() };
    try {
      const { feed, preview } = await api<Submitted>(
        base + '/link',
        'POST',
        { provider, ...(value ? { url: value } : {}) },
        { idempotencyKey: request.current.key },
      );
      request.current = null;
      setSource({ ...feed, lastRunId: preview.runId });
      setUrl('');
    } catch (e) {
      if (e instanceof ApiError && [401, 403].includes(e.status)) {
        onDenied(e.status);
        return;
      }
      setError(
        e instanceof ApiError && e.status === 400
          ? e.message
          : 'Не удалось запустить проверку. Попробуйте ещё раз.',
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="feed-row" aria-label={label}>
      <form onSubmit={submit}>
        {reportsOnly ? (
          <h3>{source?.name ?? label}</h3>
        ) : (
          <label htmlFor={inputId}>{label}</label>
        )}
        {source && (
          <small>
            {source.active ? 'Ссылка сохранена' : 'Источник отключён'} ·{' '}
            {source.host}
            {source.active &&
              (source.trusted
                ? ' · Автопубликация разрешена'
                : ' · Без автопубликации')}
          </small>
        )}
        {source?.lastSuccessAt && (
          <p>
            Последний импорт без ошибок —{' '}
            <time dateTime={source.lastSuccessAt}>
              {runTime.format(new Date(source.lastSuccessAt))}
            </time>
          </p>
        )}
        {source?.active && source.trusted && source.nextRunAt && (
          <p>
            Следующий импорт по расписанию —{' '}
            <time dateTime={source.nextRunAt}>
              {runTime.format(new Date(source.nextRunAt))}
            </time>
          </p>
        )}
        {!reportsOnly && (
          <div className="feed-controls">
            <input
              id={inputId}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              maxLength={4096}
              placeholder={
                source ? 'Новая ссылка для замены' : 'Ссылка на XML-выгрузку'
              }
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setError('');
              }}
              disabled={busy || refreshing || source?.active === false}
              required={!source}
            />
            <button
              disabled={
                busy ||
                refreshing ||
                source?.active === false ||
                (!url.trim() && !source)
              }
            >
              {busy
                ? 'Отправляем…'
                : source && !url.trim()
                  ? 'Проверить ещё раз'
                  : 'Проверить'}
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
      {source && (
        <button
          type="button"
          disabled={busy || refreshing}
          onClick={() => void refreshReports()}
        >
          {refreshing ? 'Обновляем отчёты…' : 'Обновить отчёты'}
        </button>
      )}
      {source?.lastRunId && (
        <div role="group" aria-label="Последняя проверка">
          <strong>Последняя проверка</strong>
          <FeedRunReport
            key={source.lastRunId}
            path={base + '/' + source.id + '/runs/' + source.lastRunId}
          />
        </div>
      )}
      {source?.lastApplyRunId && (
        <div role="group" aria-label="Последний импорт">
          <strong>Последний импорт</strong>
          <FeedRunReport
            key={source.lastApplyRunId}
            kind="apply"
            path={base + '/' + source.id + '/runs/' + source.lastApplyRunId}
          />
        </div>
      )}
    </section>
  );
}

export function Sources({
  base,
  reportsOnly = false,
}: {
  base: string;
  reportsOnly?: boolean;
}) {
  const [rows, setRows] = useState<Source[]>();
  const [error, setError] = useState<number>();
  const [retry, setRetry] = useState(0);
  const [adding, setAdding] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (adding) heading.current?.focus();
  }, [adding]);
  useEffect(() => {
    let current = true;
    // Skip a mount that was already discarded before the request started.
    queueMicrotask(() => {
      if (!current) return;
      api<Source[]>(base + '/links')
        .then((value) => {
          if (!Array.isArray(value)) throw new Error();
          if (current) setRows(value);
        })
        .catch((failure) => {
          if (current)
            setError(failure instanceof ApiError ? failure.status : 500);
        });
    });
    return () => {
      current = false;
    };
  }, [base, retry]);
  if (error === 401 || error === 403)
    return (
      <p role="alert">
        {error === 401
          ? 'Сеанс завершён. Войдите в аккаунт снова.'
          : 'Доступ к источникам закрыт. Проверьте права и подтверждение контактов.'}
      </p>
    );
  if (error !== undefined)
    return (
      <div role="alert">
        Не удалось загрузить источники.{' '}
        <button
          onClick={() => {
            setError(undefined);
            setRetry(retry + 1);
          }}
        >
          Повторить
        </button>
      </div>
    );
  if (!rows) return <p role="status">Загружаем источники…</p>;
  if (reportsOnly && !rows.length)
    return <p>Подключённых источников пока нет.</p>;
  const personal = !reportsOnly && base === 'v1/account/feeds';
  if (personal && !rows.length && !adding)
    return (
      <div className={styles.empty}>
        <h2>Источников пока нет</h2>
        <p>
          Укажите ссылку на XML-файл. РАУИ проверит объявления и покажет отчёт.
        </p>
        <button
          type="button"
          className={styles.add}
          onClick={() => setAdding(true)}
        >
          <Plus size={19} aria-hidden="true" /> Добавить источник
        </button>
      </div>
    );
  return (
    <>
      {personal && (
        <div>
          <h2 ref={heading} tabIndex={-1}>
            Источники объявлений
          </h2>
          <p>
            Вставьте HTTPS-ссылку в поле нужного сервиса и нажмите «Проверить».
          </p>
        </div>
      )}
      {(reportsOnly
        ? rows.map((row) => row.provider)
        : (Object.keys(sources) as Provider[])
      ).map((provider) => (
        <SourceRow
          key={provider}
          base={base}
          provider={provider}
          reportsOnly={reportsOnly}
          saved={rows.find((row) => row.provider === provider)}
          onDenied={setError}
        />
      ))}
    </>
  );
}

export default function ProfessionalFeedLinks({
  organizationId,
  onVerifyContacts,
}: {
  organizationId?: string;
  onVerifyContacts?: (() => void) | undefined;
}) {
  const base = organizationId
    ? 'v1/organizations/' + organizationId + '/feeds'
    : 'v1/account/feeds';
  const [open, setOpen] = useState(false);
  const content = (
    <>
      {onVerifyContacts ? (
        <button type="button" onClick={onVerifyContacts}>
          Подтвердить почту и телефон для импорта
        </button>
      ) : (
        <Sources key={base} base={base} />
      )}
      <p>
        <Link href="/support?write=1&topic=xml">Помощь с XML-выгрузкой</Link>
      </p>
    </>
  );
  if (!organizationId) return <div className={styles.links}>{content}</div>;
  return (
    <details
      className="feed-import"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>XML-выгрузки организации</summary>
      {open && content}
    </details>
  );
}
