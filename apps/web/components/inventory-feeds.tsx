'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/client';
import { feedProviders } from './feed-run-report';
import { Sources } from './professional-feed-links';
import styles from './inventory-feeds.module.css';

type Provider = keyof typeof feedProviders;
type Draft = {
  provider: Provider;
  revision: string;
  host: string;
  name: string | null;
};
type Organization = {
  id: string;
  name: string;
  kind: string;
  active: boolean;
  membership_role: string;
  membership_active: boolean;
};
export type FeedIdentity = { id: string; role: string; verified: boolean };
const draftsPath = 'v1/account/feeds/drafts';

function FeedForm({
  ownerId,
  base,
  draft,
  companyPicker,
  destination,
  onDone,
  onCancel,
}: {
  ownerId: string;
  base: string | null;
  draft: Draft | null;
  companyPicker: React.ReactNode;
  destination: string;
  onDone: (saved: Draft | null) => void;
  onCancel: () => void;
}) {
  const [provider, setProvider] = useState<Provider>(
    draft?.provider ?? 'yandex',
  );
  const [url, setUrl] = useState('');
  const [name, setName] = useState(draft?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const sending = useRef(false);
  const usingDraft = !!draft && !url.trim();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    let address: string | undefined;
    if (!usingDraft) {
      try {
        const candidate = new URL(url.trim());
        if (
          candidate.protocol !== 'https:' ||
          candidate.username ||
          candidate.password ||
          candidate.hash ||
          candidate.port ||
          candidate.href.length > 4096
        )
          throw new Error();
        address = candidate.href;
      } catch {
        setError(
          'Введите ссылку HTTPS на XML-файл без логина, пароля и фрагмента.',
        );
        return;
      }
    }
    if (!base && !address) return;
    const label = name.trim();
    if (label.length === 1) {
      setError('Название должно содержать не менее двух символов.');
      return;
    }
    setBusy(true);
    sending.current = true;
    setError('');
    try {
      if (base) {
        const body = {
          provider,
          ...(label && { name: label }),
          ...(usingDraft
            ? { draftRevision: draft!.revision }
            : { url: address }),
        };
        const signature = JSON.stringify(body);
        if (attempt.current?.body !== signature)
          attempt.current = { body: signature, key: crypto.randomUUID() };
        await api(base + '/link', 'POST', body, {
          idempotencyKey: attempt.current.key,
          requireSession: true,
        });
        onDone(null);
      } else {
        const saved = await api<Draft>(
          draftsPath,
          'PUT',
          { ownerId, provider, url: address, ...(label && { name: label }) },
          { requireSession: true },
        );
        onDone(saved);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) setError(e.message);
      else if (e instanceof ApiError && e.status === 403)
        setError('Недостаточно прав для выбранного источника.');
      else if (e instanceof ApiError && e.status === 409)
        setError('Источник изменился. Откройте вкладку заново.');
      else setError('Не удалось сохранить изменения. Попробуйте ещё раз.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      className={styles.form}
      aria-labelledby="feed-form-heading"
    >
      <h3 id="feed-form-heading">{draft ? 'Черновик фида' : 'Новый фид'}</h3>
      <fieldset disabled={busy}>
        {companyPicker}
        <label>
          Формат выгрузки
          <select
            value={provider}
            disabled={!!draft}
            onChange={(e) => {
              setProvider(e.target.value as Provider);
              setError('');
            }}
          >
            {(Object.entries(feedProviders) as [Provider, string][]).map(
              ([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          Ссылка на фид
          <input
            type="url"
            inputMode="url"
            required={!draft}
            maxLength={4096}
            autoComplete="off"
            spellCheck={false}
            placeholder={draft ? 'Новая ссылка для замены' : 'https://'}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError('');
            }}
          />
        </label>
        {draft && <small>Сохранённая ссылка · {draft.host}</small>}
        <label>
          Название фида (необязательно)
          <input
            maxLength={120}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <small>Название видно в кабинете.</small>
        <Link
          href="/support/placement-rules"
          target="_blank"
          rel="noopener noreferrer"
        >
          Правила размещения
        </Link>
        <p>
          {base
            ? 'Проверка предварительная. ' +
              destination +
              ' Публикация оформляется отдельно.'
            : 'Черновик хранится в вашем аккаунте РАУИ. Ссылка будет проверена по вашей команде.'}
        </p>
        <div className={styles.actions}>
          <button
            type="submit"
            className="primary"
            disabled={!url.trim() && !(base && draft)}
          >
            {base ? 'Отправить на проверку' : 'Сохранить черновик'}
          </button>
          <button type="button" onClick={onCancel}>
            Отмена
          </button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export default function InventoryFeeds({
  identity,
}: {
  identity: FeedIdentity;
}) {
  const [orgs, setOrgs] = useState<Organization[]>();
  const [orgId, setOrgId] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [orgError, setOrgError] = useState(false);
  const [draftError, setDraftError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<'new' | Draft | null>(null);
  const [notice, setNotice] = useState('');
  const [reports, setReports] = useState(false);
  const [reportVersion, setReportVersion] = useState(0);
  const personal = identity.role === 'agent';
  useEffect(() => {
    let active = true;
    api<Draft[]>(draftsPath)
      .then((list) => {
        if (!Array.isArray(list)) throw new Error();
        if (active) setDrafts(list);
      })
      .catch(() => {
        if (active) setDraftError(true);
      });
    if (!personal && identity.verified)
      api<Organization[]>('v1/organizations')
        .then((list) => {
          const manageable = list.filter(
            (row) =>
              row.active &&
              row.membership_active &&
              ['owner', 'admin'].includes(row.membership_role) &&
              ['agency', 'developer'].includes(row.kind),
          );
          if (active) setOrgs(manageable);
        })
        .catch(() => {
          if (active) setOrgError(true);
        });
    return () => {
      active = false;
    };
  }, [personal, identity.verified, identity.role, attempt]);
  const company = orgs?.find((row) => row.id === orgId);
  const base = identity.verified
    ? personal
      ? 'v1/account/feeds'
      : company
        ? 'v1/organizations/' + company.id + '/feeds'
        : null
    : null;
  function changeCompany(id: string) {
    if (orgId && editing) setEditing('new');
    setOrgId(id);
    setNotice('');
    setReports(false);
  }
  function retry() {
    setDraftError(false);
    setOrgError(false);
    setAttempt((n) => n + 1);
  }
  const companyPicker = personal ? (
    <p>
      Личная выгрузка агента
      {!identity.verified && (
        <>
          {' '}
          ·{' '}
          <Link href="/account?section=contacts">
            Подтвердите телефон для проверки
          </Link>
        </>
      )}
    </p>
  ) : !identity.verified ? (
    <p>
      Для проверки{' '}
      <Link href="/account?section=contacts">подтвердите телефон</Link> и
      выберите компанию.
    </p>
  ) : orgError ? (
    <p role="alert">
      Не удалось загрузить компании.{' '}
      <button type="button" onClick={retry}>
        Повторить
      </button>
    </p>
  ) : !orgs ? (
    <p role="status">Загружаем компании…</p>
  ) : orgs.length ? (
    <label>
      Компания
      <select value={orgId} onChange={(e) => changeCompany(e.target.value)}>
        <option value="">Выберите компанию</option>
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  ) : (
    <p>
      Для проверки нужна компания, в которой у вас есть права владельца или
      администратора.
    </p>
  );
  return (
    <section className={styles.panel} aria-labelledby="inventory-xml-heading">
      <h2 id="inventory-xml-heading">XML-выгрузка</h2>
      <p>
        Подключите фид, чтобы передать объявления на проверку из вашей системы.
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          onClick={() => {
            setEditing('new');
            setNotice('');
          }}
          disabled={!!editing}
        >
          Добавить фид
        </button>
        <Link href="/support/xml">Как подключить фид</Link>
      </div>
      {editing ? (
        <FeedForm
          key={
            (base ?? 'draft') +
            ':' +
            (editing === 'new' ? 'new' : editing.revision)
          }
          ownerId={identity.id}
          base={base}
          draft={editing === 'new' ? null : editing}
          companyPicker={companyPicker}
          destination={
            personal
              ? 'Источник будет личным.'
              : 'Компания — ' + (company?.name ?? '') + '.'
          }
          onCancel={() => setEditing(null)}
          onDone={(saved) => {
            if (saved) {
              setDrafts((items) => [
                ...items.filter((item) => item.provider !== saved.provider),
                saved,
              ]);
              setAttempt((n) => n + 1);
              setNotice('Черновик сохранён в вашем аккаунте.');
            } else {
              setAttempt((n) => n + 1);
              setReportVersion((n) => n + 1);
              setReports(true);
              setNotice('Фид отправлен на предварительную проверку.');
            }
            setEditing(null);
          }}
        />
      ) : (
        !personal && identity.verified && companyPicker
      )}
      {notice && <p role="status">{notice}</p>}
      {draftError && (
        <p role="alert">
          Не удалось загрузить черновики.{' '}
          <button type="button" onClick={retry}>
            Повторить
          </button>
        </p>
      )}
      {drafts.length > 0 && (
        <section className={styles.draft}>
          <h3>Личные черновики</h3>
          <ul>
            {drafts.map((d) => (
              <li key={d.provider}>
                <strong>{d.name ?? feedProviders[d.provider]}</strong> ·{' '}
                {d.host}
                <div className={styles.actions}>
                  <button
                    disabled={!!editing}
                    onClick={() => {
                      setEditing(d);
                      setNotice('');
                    }}
                  >
                    Открыть черновик
                  </button>
                  <button
                    disabled={!!editing}
                    onClick={() => {
                      void api(
                        draftsPath + '/' + d.provider + '/' + d.revision,
                        'DELETE',
                        undefined,
                        { requireSession: true },
                      )
                        .then(() => {
                          setDrafts((items) =>
                            items.filter(
                              (item) => item.revision !== d.revision,
                            ),
                          );
                          setAttempt((n) => n + 1);
                          setNotice('Черновик удалён.');
                        })
                        .catch(() =>
                          setNotice(
                            'Не удалось удалить черновик. Попробуйте ещё раз.',
                          ),
                        );
                    }}
                  >
                    Удалить черновик
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {base && (
        <details
          className="feed-import"
          open={reports}
          onToggle={(e) => setReports(e.currentTarget.open)}
        >
          <summary>Источники и отчёты</summary>
          {reports && (
            <Sources key={base + reportVersion} base={base} reportsOnly />
          )}
        </details>
      )}
    </section>
  );
}
