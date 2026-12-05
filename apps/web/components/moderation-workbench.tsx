'use client';
import Link from 'next/link';
import ListingExternalMediaLinks from './listing-external-media-links';
import type { ListingExternalMedia } from '../lib/listing-external-media';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, money } from '../lib/client';
import { attributeLabels, attributeValue, dealLabel } from '../lib/labels';
import { readRoomDetails, roomLayoutLabels } from '../lib/listing-room-details';
type Case = {
  id: string;
  listing_id: string;
  listing_version: number;
  title?: string;
  address?: string;
  created_at?: string;
  state: string;
  complaint_review?: boolean;
};
type Materials = {
  complaints?: string[] | null;
  activeEdit?: boolean;
  caseId: string;
  listingVersion: number;
  author?: {
    publicId: string;
    displayName: string;
    role: string;
    organizationName: string | null;
    totalListings?: number;
    rejectedByStaff: number;
    confirmedViolations: number;
  };
  listing: {
    id: string;
    title: string;
    externalMedia?: ListingExternalMedia;
    description: string;
    price: number;
    deal_type: string;
    version: number;
    terms?: Record<string, unknown>;
  };
  property: {
    address: string;
    category_code: string;
    attributes: Record<string, unknown>;
  };
  media: { id: string; kind: string; state: string; rotation?: number }[];
};

const authorRoleLabels: Record<string, string> = {
  buyer: 'Покупатель или арендатор',
  owner: 'Собственник',
  agent: 'Агент',
  agency: 'Агентство',
  developer: 'Застройщик',
  admin: 'Администратор',
};

const rejectionTemplates = [
  {
    id: 'unrelated',
    label: 'Материалы не относятся к объекту',
    reason:
      'Оставьте в объявлении сведения об указанном объекте. Уберите текст, фотографии и ссылки, которые относятся к другим объектам.',
    section: '',
  },
  {
    id: 'contacts',
    label: 'Контакты или реклама в описании',
    reason:
      'Уберите из заголовка и описания телефоны, ссылки на мессенджеры и рекламу. Добавьте способ связи в раздел «Контакты».',
    section: 'description',
  },
  {
    id: 'media',
    label: 'Замечание к фотографиям или видео',
    reason:
      'Замените размытые, повторяющиеся или чужие фотографии снимками этого объекта. Удалите ролик, если в нём показан другой объект, и добавьте видео этого объекта.',
    section: 'photos',
  },
  {
    id: 'facts',
    label: 'Сведения об объекте расходятся',
    reason:
      'Сверьте адрес, площадь, этаж и число комнат с данными объекта. Исправьте неверные характеристики и согласуйте с ними описание.',
    section: 'property',
  },
  {
    id: 'inappropriate',
    label: 'Недопустимый текст или изображения',
    reason:
      'Удалите из объявления оскорбления и недопустимые изображения. Опишите объект и условия сделки нейтрально и добавьте фотографии объекта.',
    section: '',
  },
];

const termLabels: Record<string, string> = {
  saleType: 'Вид продажи',
  paymentType: 'Способ оплаты',
  paymentOptions: 'Способы оплаты',
  mortgage: 'Ипотека',
  bargaining: 'Торг',
  negotiable: 'Возможен торг',
  ownershipPeriod: 'Срок владения',
  ownerCount: 'Количество собственников',
  minorOwners: 'Несовершеннолетние собственники',
  registeredResidents: 'Зарегистрированные жильцы',
  minorResidents: 'Несовершеннолетние жильцы',
  deposit: 'Залог',
  prepayment: 'Предоплата',
  commission: 'Комиссия',
  commissionMode: 'Формат комиссии',
  commissionFixed: 'Фиксированная комиссия',
  commissionPercent: 'Комиссия, %',
  partnerCommission: 'Партнёрская комиссия',
  partnerCommissionType: 'Формат партнёрской комиссии',
  partnerCommissionAmount: 'Размер партнёрской комиссии',
  utilitiesIncluded: 'Коммунальные платежи включены',
  utilitiesByMeter: 'Счётчики оплачиваются отдельно',
  childrenPolicy: 'Можно с детьми',
  petsPolicy: 'Можно с животными',
  smokingPolicy: 'Можно курить',
  guestCapacity: 'Максимум гостей',
  availableFrom: 'Доступно с',
  availableUntil: 'Доступно до',
  minimumNights: 'Минимум ночей',
  houseOffer: 'Дом целиком или часть',
  contactMode: 'Способ связи',
  contactName: 'Контактное лицо',
};

function termValue(value: unknown): string {
  if (Array.isArray(value))
    return value.map(termValue).filter(Boolean).join(', ');
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean' || typeof value === 'number')
    return attributeValue(value);
  if (value && typeof value === 'object') {
    const { type, amount } = value as { type?: string; amount?: unknown };
    if (typeof amount === 'number')
      return `${amount.toLocaleString('ru-RU')} ${type === 'percent' ? '%' : '₽'}`;
  }
  return '';
}
type Action = {
  caseId: string;
  decision: 'approve' | 'reject';
  reason: string;
  section?: string;
  confirmedViolation?: boolean;
  submitted?: boolean;
  key: string;
};
const queueAccessLost = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);
const isSessionExpired = (error: unknown) =>
  error instanceof ApiError && error.status === 401;
const pageSize = 25;
function queuePath(query: string, after = '') {
  const params = new URLSearchParams({ limit: String(pageSize + 1) });
  if (query) params.set('q', query);
  if (after) params.set('after', after);
  return 'v1/admin/moderation?' + params.toString();
}
export default function ModerationWorkbench() {
  const [queue, setQueue] = useState<Case[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [cursors, setCursors] = useState<string[]>(['']);
  const [materials, setMaterials] = useState<Materials>();
  const [reason, setReason] = useState('');
  const [section, setSection] = useState('');
  const [action, setAction] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    let live = true;
    const requests = generation;
    api<Case[]>(queuePath(''))
      .then((rows) => {
        if (live) setQueue(rows);
      })
      .catch((failure: unknown) => {
        if (live) {
          setSessionExpired(isSessionExpired(failure));
          setError(
            'Не удалось загрузить очередь. Проверьте доступ и обновите страницу.',
          );
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
      requests.current++;
    };
  }, []);
  async function open(item: Case) {
    const current = ++generation.current;
    setMaterials(undefined);
    setAction(undefined);
    setReason('');
    setSection('');
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const value = await api<Materials>(
        `v1/admin/moderation/${item.id}/materials`,
      );
      if (current === generation.current) {
        if (
          value.caseId !== item.id ||
          value.listingVersion !== item.listing_version ||
          value.listing.version !== value.listingVersion
        )
          throw new Error('stale');
        setMaterials(value);
      }
    } catch (failure) {
      if (current === generation.current) {
        if (queueAccessLost(failure)) {
          setQueue([]);
          setSessionExpired(isSessionExpired(failure));
          setError('Доступ к материалам завершился. Проверьте вход и права.');
        } else {
          setError('Материалы недоступны или изменились. Обновите очередь.');
        }
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  async function reloadQueue(nextQuery = query, nextCursors = cursors) {
    if (busy) return;
    const current = ++generation.current;
    if (nextQuery !== query || nextCursors !== cursors) {
      setQueue([]);
      setQuery(nextQuery);
      setCursors(nextCursors);
      setNotice('');
    }
    setMaterials(undefined);
    setAction(undefined);
    setReason('');
    setError('');
    setLoading(true);
    try {
      const rows = await api<Case[]>(queuePath(nextQuery, nextCursors.at(-1)));
      if (current === generation.current) {
        setQueue(rows);
        setSessionExpired(false);
      }
    } catch (failure) {
      if (current === generation.current) {
        if (queueAccessLost(failure)) setQueue([]);
        setSessionExpired(isSessionExpired(failure));
        setError(
          'Не удалось загрузить очередь. Проверьте доступ и повторите запрос.',
        );
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  function prepare(decision: Action['decision']) {
    if (!materials || reason.trim().length < 3 || busy) return;
    setError('');
    setAction({
      caseId: materials.caseId,
      decision,
      reason: reason.trim(),
      ...(decision === 'reject' && section && { section }),
      key: crypto.randomUUID(),
    });
  }
  async function confirm() {
    if (!action || busy) return;
    const current = generation.current;
    setAction({ ...action, submitted: true });
    setBusy(true);
    setError('');
    try {
      await api(
        `v1/admin/moderation/${action.caseId}/decision`,
        'POST',
        {
          decision: action.decision,
          reason: action.reason,
          ...(action.section && { section: action.section }),
          ...(action.decision === 'reject' &&
            action.confirmedViolation && { confirmedViolation: true }),
        },
        { idempotencyKey: action.key },
      );
      if (current !== generation.current) return;
      setMaterials(undefined);
      setAction(undefined);
      setReason('');
      setQueue((items) => items.filter(({ id }) => id !== action.caseId));
      setNotice(
        materials?.activeEdit
          ? action.decision === 'approve'
            ? 'Правки применены к опубликованному объявлению.'
            : 'Правки отклонены. Опубликованная версия доступна в каталоге.'
          : 'Решение сохранено.',
      );
      try {
        const rows = await api<Case[]>(queuePath(query, cursors.at(-1)));
        if (current === generation.current) setQueue(rows);
      } catch (failure) {
        if (current === generation.current) {
          if (queueAccessLost(failure)) setQueue([]);
          setSessionExpired(isSessionExpired(failure));
          setError(
            'Очередь не обновилась. Нажмите «Обновить очередь», чтобы повторить запрос.',
          );
        }
      }
    } catch (failure) {
      if (current === generation.current) {
        if (isSessionExpired(failure)) {
          setSessionExpired(true);
          setQueue([]);
          setMaterials(undefined);
          setAction(undefined);
          setReason('');
          setNotice('');
          setError(
            'Сессия завершилась. Войдите снова, чтобы продолжить проверку.',
          );
          return;
        }
        setError(
          failure instanceof ApiError && failure.status === 409
            ? failure.message
            : 'Решение не подтверждено сервером. Проверьте доступ или повторите запрос.',
        );
      }
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  const author = materials?.author;
  const readyPhotoCount =
    materials?.media.filter(
      ({ kind, state }) => kind === 'photo' && state === 'ready',
    ).length ?? 0;
  const warnings: string[] = [];
  if (materials) {
    if (materials.listing.title.trim().length < 3)
      warnings.push('Не указано название.');
    if (materials.listing.description.trim().length < 15)
      warnings.push('В описании должно быть не менее 15 символов.');
    if (
      !Number.isFinite(Number(materials.listing.price)) ||
      Number(materials.listing.price) <= 0
    )
      warnings.push('Проверьте цену.');
    const text = (
      materials.listing.title +
      ' ' +
      materials.listing.description
    ).toLocaleLowerCase('ru');
    if (
      /(?:предоплат|переведите|оплат).{0,80}(?:до\s+просмотр|before\s+viewing)/u.test(
        text,
      ) ||
      /advance payment.{0,50}before viewing/u.test(text)
    )
      warnings.push(
        'Проверьте условия аванса: оплата до просмотра может требовать уточнения.',
      );
    if (
      /(?:паспорт|passport).{0,60}(?:https?:\/\/|телеграм|telegram)/u.test(text)
    )
      warnings.push('Проверьте запрос персональных данных в описании.');
  }
  return (
    <section aria-labelledby="moderation-title">
      <h1 id="moderation-title">Проверка объявлений</h1>
      <p>
        Решения принимает сотрудник. Доступ к проверке и решениям назначает
        администратор.
      </p>
      {error && <p role="alert">{error}</p>}
      {sessionExpired && <Link href="/account">Войти снова</Link>}
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">Загрузка…</p>}
      <form
        role="search"
        aria-label="Поиск по очереди модерации"
        onSubmit={(event) => {
          event.preventDefault();
          void reloadQueue(queryInput.trim(), ['']);
        }}
      >
        <label>
          Адрес, название или номер объявления
          <input
            type="search"
            value={queryInput}
            maxLength={200}
            disabled={busy || loading}
            onChange={(event) => setQueryInput(event.target.value)}
          />
        </label>
        <button type="submit" disabled={busy || loading}>
          Найти
        </button>
        {query && (
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => {
              setQueryInput('');
              void reloadQueue('', ['']);
            }}
          >
            Сбросить поиск
          </button>
        )}
      </form>
      <button disabled={busy || loading} onClick={() => void reloadQueue()}>
        Обновить очередь
      </button>
      <ul>
        {queue.slice(0, pageSize).map((item) => (
          <li id={'moderation-case-' + item.id} key={item.id}>
            {item.title && <strong>{item.title}</strong>}
            {item.state === 'pending_edit' && (
              <p>Правки активного объявления</p>
            )}
            {item.complaint_review && <p>Жалоба на объявление</p>}
            {item.address && <p>{item.address}</p>}
            {item.created_at && (
              <p>
                Поступило{' '}
                <time dateTime={item.created_at}>
                  {new Date(item.created_at).toLocaleString('ru-RU', {
                    timeZone: 'Europe/Moscow',
                  })}{' '}
                  мск
                </time>
              </p>
            )}
            <button disabled={busy} onClick={() => void open(item)}>
              Открыть проверку {item.listing_id}, версия {item.listing_version}
            </button>
          </li>
        ))}
      </ul>
      {(cursors.length > 1 || queue.length > pageSize) && (
        <nav className="actions" aria-label="Страницы очереди">
          {cursors.length > 1 && (
            <button
              disabled={busy || loading}
              onClick={() => void reloadQueue(query, cursors.slice(0, -1))}
            >
              Назад
            </button>
          )}
          <span>Страница {cursors.length}</span>
          {queue.length > pageSize && (
            <button
              disabled={busy || loading}
              onClick={() =>
                void reloadQueue(query, [...cursors, queue[pageSize - 1]!.id])
              }
            >
              Далее
            </button>
          )}
        </nav>
      )}
      {!loading && !error && queue.length === 0 && (
        <p>
          {query
            ? 'По вашему запросу объявлений на проверке нет.'
            : 'Нет объявлений на проверке.'}
        </p>
      )}
      {materials && (
        <article>
          {materials.complaints?.length ? (
            <section>
              <h3>Жалобы на объявление</h3>
              <ul>
                {materials.complaints.map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {materials.activeEdit && <p>Проверка правок активного объявления</p>}
          <h2>{materials.listing.title || 'Без названия'}</h2>
          <p>Версия {materials.listingVersion}</p>
          <p>{materials.property.address}</p>
          <p>{money(Number(materials.listing.price))}</p>
          {materials.activeEdit || materials.complaints?.length ? (
            <Link href={'/listings/' + materials.listing.id}>
              Открыть опубликованную версию
            </Link>
          ) : null}
          {author && (
            <section>
              <h3>Автор объявления</h3>
              <dl>
                <div>
                  <dt>Имя</dt>
                  <dd>{author.displayName}</dd>
                </div>
                <div>
                  <dt>Номер автора</dt>
                  <dd>{author.publicId}</dd>
                </div>
                <div>
                  <dt>Роль</dt>
                  <dd>{authorRoleLabels[author.role] ?? 'Пользователь'}</dd>
                </div>
                {author.organizationName && (
                  <div>
                    <dt>Организация</dt>
                    <dd>{author.organizationName}</dd>
                  </div>
                )}
                {author.totalListings !== undefined && (
                  <div>
                    <dt>Всего объявлений</dt>
                    <dd>{author.totalListings}</dd>
                  </div>
                )}
                <div>
                  <dt>Отклонено модераторами</dt>
                  <dd>{author.rejectedByStaff}</dd>
                </div>
                <div>
                  <dt>Подтверждённые нарушения</dt>
                  <dd>{author.confirmedViolations}</dd>
                </div>
              </dl>
              <button
                type="button"
                disabled={busy || !!action}
                onClick={() => {
                  const authorQuery = 'author:' + author.publicId;
                  setQueryInput(authorQuery);
                  void reloadQueue(authorQuery, ['']);
                }}
              >
                Заявки автора
              </button>
            </section>
          )}
          {materials.activeEdit && (
            <section>
              <h3>Тип сделки и условия</h3>
              <p>{dealLabel(materials.listing.deal_type)}</p>
              {materials.listing.terms && (
                <dl>
                  {Object.entries(materials.listing.terms).map(
                    ([key, value]) => {
                      const label = termLabels[key];
                      const description = termValue(value);
                      return label && description ? (
                        <div key={key}>
                          <dt>{label}</dt>
                          <dd>{description}</dd>
                        </div>
                      ) : null;
                    },
                  )}
                </dl>
              )}
            </section>
          )}
          <p style={{ whiteSpace: 'pre-wrap' }}>
            {materials.listing.description}
          </p>
          <h3>Характеристики объекта</h3>
          <dl>
            {Object.entries(materials.property.attributes)
              .filter(
                ([key, value]) =>
                  key !== 'room_details' &&
                  Object.hasOwn(attributeLabels, key) &&
                  (typeof value === 'string' ||
                    typeof value === 'boolean' ||
                    (typeof value === 'number' && Number.isFinite(value))),
              )
              .map(([key, value]) => (
                <div key={key}>
                  <dt>{attributeLabels[key]}</dt>
                  <dd>{attributeValue(value)}</dd>
                </div>
              ))}
            {readRoomDetails(materials.property.attributes.room_details).map(
              (room, index) =>
                (room.area !== undefined || room.layout) && (
                  <div key={index}>
                    <dt>Комната {index + 1}</dt>
                    <dd>
                      {[
                        room.area !== undefined &&
                          `${room.area.toLocaleString('ru-RU')} м²`,
                        room.layout && roomLayoutLabels[room.layout],
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </dd>
                  </div>
                ),
            )}
          </dl>
          <h3>Фотографии</h3>
          <p>Готовых фотографий: {readyPhotoCount}.</p>
          {!materials.activeEdit &&
            (readyPhotoCount < 5 || readyPhotoCount > 21) && (
              <p>Для одобрения нужно от 5 до 21 готовой фотографии.</p>
            )}
          <ListingExternalMediaLinks media={materials.listing.externalMedia} />
          {materials.media.some(({ state }) => state !== 'ready') && (
            <p>
              Для одобрения обработка всех загруженных файлов должна завершиться
              успешно.
            </p>
          )}
          {materials.media
            .filter(
              (item) =>
                item.state === 'ready' &&
                ['photo', 'floor_plan'].includes(item.kind),
            )
            .map((item) => {
              const isFloorPlan = item.kind === 'floor_plan';
              const mediaPath = `/api/v1/admin/moderation/${materials.caseId}/media/${item.id}`;
              return (
                <a
                  key={item.id}
                  href={mediaPath + '/large'}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={
                    isFloorPlan
                      ? 'Открыть планировку объекта'
                      : 'Открыть фотографию объекта'
                  }
                >
                  <img
                    src={mediaPath + '/small'}
                    alt={
                      isFloorPlan
                        ? 'Планировка объекта для проверки'
                        : 'Фотография объекта для проверки'
                    }
                    width={320}
                    style={
                      item.rotation
                        ? { transform: `rotate(${item.rotation}deg)` }
                        : undefined
                    }
                  />
                </a>
              );
            })}
          {!materials.media.some(
            (item) =>
              item.state === 'ready' &&
              ['photo', 'floor_plan'].includes(item.kind),
          ) && <p>Готовые фотографии отсутствуют.</p>}
          <h3>Помощник проверки</h3>
          <p>
            Подсказки по тексту не подтверждают достоверность объекта. Проверьте
            материалы самостоятельно.
          </p>
          {warnings.length ? (
            <ul>
              {warnings.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : (
            <p>Текстовые подсказки отсутствуют. Ручная проверка обязательна.</p>
          )}
          <label>
            Шаблон замечания
            <select
              defaultValue=""
              disabled={busy || !!action}
              onChange={(event) => {
                const template = rejectionTemplates.find(
                  ({ id }) => id === event.target.value,
                );
                if (!template) return;
                setReason(template.reason);
                setSection(template.section);
              }}
            >
              <option value="">Выберите замечание</option>
              {rejectionTemplates.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Причина решения
            <textarea
              value={reason}
              maxLength={2000}
              disabled={busy || !!action}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <label>
            Где автору исправить замечание
            <select
              value={section}
              disabled={busy || !!action}
              onChange={(event) => setSection(event.target.value)}
            >
              <option value="">Всё объявление</option>
              <option value="property">Характеристики</option>
              <option value="description">Заголовок и описание</option>
              <option value="price">Цена и условия</option>
              <option value="contacts">Контакты</option>
              <option value="photos">Фотографии и планировка</option>
            </select>
          </label>
          <button
            disabled={busy || !!action || reason.trim().length < 3}
            onClick={() => prepare('approve')}
          >
            {materials.activeEdit ? 'Одобрить правки' : 'Одобрить'}
          </button>
          <button
            disabled={busy || !!action || reason.trim().length < 3}
            onClick={() => prepare('reject')}
          >
            {materials.activeEdit ? 'Отклонить правки' : 'Отклонить'}
          </button>
          {action && (
            <div role="group" aria-label="Подтверждение решения">
              <p>
                {action.decision === 'approve' ? 'Одобрить' : 'Отклонить'}{' '}
                {materials.activeEdit ? 'правки объявления' : 'объявление'}?
                {' Причина: '}
                {action.reason}
              </p>
              {action.decision === 'reject' && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!action.confirmedViolation}
                    disabled={busy || !!action.submitted}
                    onChange={(event) =>
                      setAction({
                        ...action,
                        confirmedViolation: event.target.checked,
                      })
                    }
                  />
                  Считать нарушением
                </label>
              )}
              <button disabled={busy} onClick={() => void confirm()}>
                Подтвердить решение
              </button>
              <button disabled={busy} onClick={() => setAction(undefined)}>
                Отмена
              </button>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
