'use client';
import Link from 'next/link';
import {
  apartmentRentalTerms,
  isShortRentTime,
  listingTermVisible,
} from '@raui/types/product';
import {
  formatVacantFrom,
  longRentDurationLabels,
  readLongRentDuration,
  shortRentTimeLabels,
} from '../lib/rental-facts';
import ListingExternalMediaLinks from './listing-external-media-links';
import type { ListingExternalMedia } from '../lib/listing-external-media';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';
import {
  attributeLabels,
  attributeValue,
  dealLabel,
  formatListingPrice,
  houseOfferLabels,
  listingAttributeValue,
  readHouseOffer,
  saleTypeOption,
} from '../lib/labels';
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
  canDecide: boolean;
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
  longRentDuration: 'Срок аренды',
  commission: 'Комиссия',
  commissionMode: 'Формат комиссии',
  commissionPayer: 'Кто платит комиссию',
  commissionFixed: 'Фиксированная комиссия',
  commissionPercent: 'Комиссия, %',
  partnerCommission: 'Партнёрская комиссия',
  partnerCommissionType: 'Формат партнёрской комиссии',
  partnerCommissionAmount: 'Размер партнёрской комиссии',
  rentalPartnerBonusPercent: 'Бонус посреднику, %',
  vacantFrom: 'Дата освобождения',
  utilitiesFullBill: 'Арендатор оплачивает всю квитанцию',
  utilitiesIncluded: 'Коммунальные платежи включены',
  utilitiesByMeter: 'Счётчики оплачиваются отдельно',
  childrenPolicy: 'Можно с детьми',
  petsPolicy: 'Можно с животными',
  smokingPolicy: 'Можно курить',
  guestCapacity: 'Максимум гостей',
  availableFrom: 'Доступно с',
  availableUntil: 'Доступно до',
  minimumNights: 'Минимум ночей',
  ...shortRentTimeLabels,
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
function reviewedTerm(key: string, value: unknown) {
  if (
    key === 'vacantFrom' ||
    key === 'availableFrom' ||
    key === 'availableUntil'
  )
    return formatVacantFrom(value);
  if (key === 'saleType') return saleTypeOption(value)?.label;
  if (key === 'longRentDuration') {
    const duration = readLongRentDuration(value);
    return duration && longRentDurationLabels[duration];
  }
  if (key === 'houseOffer') {
    const offer = readHouseOffer(value);
    return offer && houseOfferLabels[offer];
  }
  if (key === 'commissionMode' || key === 'partnerCommissionType') {
    if (value === 'percent') return 'Процент от цены';
    if (value === 'fixed') return 'Фиксированная сумма';
    if (value === 'none') return 'Без комиссии';
    return '';
  }
  if (key === 'deposit' || key === 'commissionFixed')
    return typeof value === 'number' && Number.isFinite(value)
      ? formatListingPrice(value, '', 2)
      : '';
  if (key === 'commission')
    return typeof value === 'number' && Number.isFinite(value)
      ? value.toLocaleString('ru-RU') + ' %'
      : '';
  if (key === 'rentalPartnerBonusPercent')
    return typeof value === 'number' && value >= 0 && value <= 100
      ? value.toLocaleString('ru-RU')
      : '';
  if (key === 'commissionPayer') {
    if (value === 'owner') return 'Собственник';
    if (value === 'tenant') return 'Арендатор';
    return '';
  }
  return termValue(value);
}
type Action = {
  caseId: string;
  decision: 'approve' | 'reject';
  reason: string;
  section?: string;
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
async function loadMaterials(caseId: string, version: number) {
  const value = await api<Materials>(`v1/admin/moderation/${caseId}/materials`);
  if (
    value.caseId !== caseId ||
    value.listingVersion !== version ||
    value.listing.version !== version
  )
    throw new ApiError('Материалы изменились.', 409);
  return value;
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
      const value = await loadMaterials(item.id, item.listing_version);
      if (current === generation.current) setMaterials(value);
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
    if (materials?.canDecide !== true || reason.trim().length < 3 || busy)
      return;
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
    if (!action || materials?.canDecide !== true || busy) return;
    const current = generation.current;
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
      if (current !== generation.current) return;
      let accessLost = isSessionExpired(failure) ? failure : undefined;
      if (failure instanceof ApiError && failure.status === 403) {
        try {
          const currentMaterials = await loadMaterials(
            action.caseId,
            materials.listingVersion,
          );
          if (current !== generation.current) return;
          if (currentMaterials.canDecide === false) {
            setMaterials(currentMaterials);
            setAction(undefined);
            setReason('');
            setSection('');
            setError('Право принимать решение по этому объявлению недоступно.');
            return;
          }
        } catch (checkFailure) {
          if (current !== generation.current) return;
          if (queueAccessLost(checkFailure)) accessLost = checkFailure;
          else if (
            checkFailure instanceof ApiError &&
            [404, 409].includes(checkFailure.status)
          ) {
            setMaterials(undefined);
            setAction(undefined);
            setReason('');
            setSection('');
            setError('Материалы недоступны или изменились. Обновите очередь.');
            return;
          }
        }
      }
      if (accessLost) {
        const expired = isSessionExpired(accessLost);
        setSessionExpired(expired);
        setQueue([]);
        setMaterials(undefined);
        setAction(undefined);
        setReason('');
        setSection('');
        setNotice('');
        setError(
          expired
            ? 'Сессия завершилась. Войдите снова, чтобы продолжить проверку.'
            : 'Доступ к материалам завершился. Проверьте вход и права.',
        );
        return;
      }
      setError(
        failure instanceof ApiError && failure.status === 409
          ? failure.message
          : 'Решение не подтверждено сервером. Проверьте доступ или повторите запрос.',
      );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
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
        {queue.slice(0, pageSize).map((item, index) => (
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
            <button
              aria-label={`Открыть проверку: ${item.address || item.title || 'объявление № ' + ((cursors.length - 1) * pageSize + index + 1)}, версия ${item.listing_version}`}
              disabled={busy}
              onClick={() => void open(item)}
            >
              Открыть проверку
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
          {Number(materials.listing.price) > 0 && (
            <p>
              {formatListingPrice(
                materials.listing.price,
                materials.listing.deal_type,
                2,
              )}
            </p>
          )}
          {materials.activeEdit && (
            <section>
              <h3>Тип сделки и условия</h3>
              <p>{dealLabel(materials.listing.deal_type)}</p>
              {materials.listing.terms && (
                <dl>
                  {Object.entries(materials.listing.terms).map(
                    ([key, value]) => {
                      if (
                        apartmentRentalTerms.some((name) => name === key) &&
                        !listingTermVisible(
                          materials.listing.deal_type,
                          materials.property.category_code,
                          key,
                        )
                      )
                        return null;
                      if (
                        Object.hasOwn(shortRentTimeLabels, key) &&
                        (!isShortRentTime(value) ||
                          !listingTermVisible(
                            materials.listing.deal_type,
                            materials.property.category_code,
                            key,
                          ))
                      )
                        return null;
                      const label = termLabels[key];
                      const description = reviewedTerm(key, value);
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
                  <dd>{listingAttributeValue(key, value)}</dd>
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
            (readyPhotoCount < 3 || readyPhotoCount > 21) && (
              <p>Для одобрения нужно от 3 до 21 готовой фотографии.</p>
            )}
          <ListingExternalMediaLinks media={materials.listing.externalMedia} />
          {materials.media.some(
            ({ state, kind }) =>
              state !== 'ready' && !(kind === 'photo' && state === 'failed'),
          ) && (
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
            .map((item) => (
              <img
                key={item.id}
                src={`/api/v1/admin/moderation/${materials.caseId}/media/${item.id}/small`}
                alt={
                  item.kind === 'floor_plan'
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
            ))}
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
          {materials.canDecide === true && (
            <>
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
                  <button disabled={busy} onClick={() => void confirm()}>
                    Подтвердить решение
                  </button>
                  <button disabled={busy} onClick={() => setAction(undefined)}>
                    Отмена
                  </button>
                </div>
              )}
            </>
          )}
        </article>
      )}
    </section>
  );
}
