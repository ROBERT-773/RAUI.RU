import CabinetListingsTable from './cabinet-listings-table';
import { Eye, Heart, MessageCircle, Phone } from 'lucide-react';
import Link from 'next/link';
import styles from './cabinet-listings-table.module.css';
import { useContext, useId, useRef, useState, type Ref } from 'react';
import CabinetListingFilters, {
  InventoryListingFilters,
  type CabinetInventoryView,
} from './cabinet-listing-filters';
import {
  DraftSavedAt,
  draftName,
  ListingDraftContext,
} from './listing-form-drafts';
import PublicationDeadline from './publication-deadline';
import { ListingRowMenu, RowAction } from './listing-row-actions';
import {
  ListingSelectionToolbar,
  type ListingSelectionAction,
  type ListingSelectionResult,
} from './listing-selection-toolbar';
import ListingRowPrice from './listing-row-price';
import {
  formatBonusCredits,
  formatPromotionDate,
  type ListingPromotionControls,
} from './listing-promotion';
import promotionStyles from './listing-promotion.module.css';
import { promotionTariffsPath } from '../lib/promotion-tariffs';
import { formatListingPrice } from '../lib/labels';
import { stationLines } from '../lib/nearby-metro';
import { displayPartnerCommission } from '../lib/partner-commission';

type Props = {
  headingRef?: Ref<HTMLHeadingElement>;
  inventory?: boolean;
  view?: CabinetInventoryView;
  onViewChange?: (view: CabinetInventoryView) => void;
  activeListingId?: string | undefined;
  readOnly?: boolean;
  promotion?: ListingPromotionControls | undefined;
  items: {
    id: string;
    title: string;
    status: string;
    publication_expired?: boolean;
    can_restore_archive?: boolean;
    address?: string | undefined;
    price?: string | null | undefined;
    area?: string | null | undefined;
    floor?: string | null | undefined;
    deal_type?: string | undefined;
    representation?: string | undefined;
    published_at?: string | null | undefined;
    updated_at?: string | undefined;
    views?: number;
    contact_reveals?: number | null;
    favorites?: number;
    unique_contacts_today?: number;
    recorded_views?: number | null;
    lifetime_inquiries?: number | null;
    recorded_favorite_additions?: number | null;
    recorded_call_clicks?: number | null;
    version?: number;
    cover_photo_id?: string | null;
    cabinet_metro?: {
      name: string;
      walk_minutes?: string | number | null;
      transit_minutes?: string | number | null;
    }[];
    cabinet_locality?: string | null;
    cabinet_latitude?: number | null;
    cabinet_longitude?: number | null;
    terms?: Record<string, string | number | boolean>;
    canViewActivity?: boolean;
    canDuplicate?: boolean;
  }[];
  loadFailed: boolean;
  checking: boolean;
  more: boolean;
  filters?: string;
  filtersDisabled?: boolean;
  onSearch?: (filters: string, reloadDrafts?: () => Promise<void>) => void;
  retryDisabled: boolean;
  openDisabled: boolean;
  draftHref?: (id: string) => string;
  loadMoreDisabled: boolean;
  onRetry: (reloadDrafts?: () => Promise<void>) => void;
  onOpen: (id: string, edit?: boolean) => void;
  onActivity?: (id: string) => void;
  onRenew?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onChangeStatus?: (id: string, status: 'paused' | 'archived') => void;
  onDelete?: (id: string) => void;
  onBulkAction?: (
    action: ListingSelectionAction,
    ids: readonly string[],
  ) => Promise<ListingSelectionResult | undefined>;
  onPriceChange?: (
    id: string,
    version: number,
    price: number,
  ) => Promise<boolean>;
  onLoadMore: (reloadDrafts?: () => Promise<void>) => void;
};

function addressKey(value: string) {
  return value
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/\s+/g, ' ');
}

const threeDaysMs = 3 * 24 * 60 * 60 * 1000;

function rowTitle(title: string, address: string, locality?: string | null) {
  if (!title || !address) return title || address;
  const titleParts = title.split(',');
  const addressParts = address.split(',');
  const knownLocality =
    locality && addressKey(addressParts[0] ?? '') === addressKey(locality);
  const variants =
    knownLocality || addressParts.length >= 3
      ? [addressParts, addressParts.slice(1)]
      : [addressParts];
  for (const suffix of variants) {
    if (titleParts.length <= suffix.length || suffix.length < 2) continue;
    if (
      titleParts
        .slice(-suffix.length)
        .every(
          (part, index) => addressKey(part) === addressKey(suffix[index] ?? ''),
        )
    ) {
      const shortTitle = titleParts.slice(0, -suffix.length).join(',').trim();
      if (shortTitle) return shortTitle;
    }
  }
  return title;
}

function listingFees(item: Props['items'][number]) {
  const {
    commission,
    commissionFixed,
    commissionMode,
    partnerCommissionType,
    partnerCommissionAmount,
    deposit,
  } = item.terms ?? {};
  const amount =
    typeof commissionFixed === 'number' ? commissionFixed : commission;
  const fee =
    commissionMode === 'none' || amount === 0
      ? 'Без комиссии'
      : typeof amount === 'number' && Number.isFinite(amount) && amount > 0
        ? 'Комиссия: ' +
          amount.toLocaleString('ru-RU') +
          (typeof commissionFixed === 'number' ? ' ₽' : '%')
        : '';
  const partnerFee = displayPartnerCommission(
    partnerCommissionType,
    partnerCommissionAmount,
    Number(item.price),
  );
  return [
    fee,
    partnerFee && 'Партнёру: ' + partnerFee,
    typeof deposit === 'number' && Number.isFinite(deposit) && deposit >= 0
      ? deposit === 0
        ? 'Без залога'
        : 'Залог: ' + deposit.toLocaleString('ru-RU') + ' ₽'
      : '',
  ].filter(Boolean);
}

function pricePerSquareMetre(item: Props['items'][number]) {
  const price = Number(item.price);
  const area = Number(item.area);
  if (
    item.deal_type !== 'sale' ||
    !Number.isFinite(price) ||
    !Number.isFinite(area) ||
    price <= 0 ||
    area <= 0
  )
    return null;
  const amount = price / area;
  if (!Number.isFinite(amount)) return null;
  return amount < 1
    ? 'Менее 1 ₽/м²'
    : formatListingPrice(amount, 'sale') + '/м²';
}

function rowMetro(item: Props['items'][number]) {
  const stations = (item.cabinet_metro ?? [])
    .filter(({ name }) => name.trim())
    .slice(0, 3);
  if (!stations.length) return null;
  return (
    <ul className={styles.metroList} aria-label="Метро и МЦД">
      {stations.map(({ name, walk_minutes, transit_minutes }, index) => {
        const lines = stationLines(
          name,
          item.cabinet_locality ?? undefined,
          item.cabinet_latitude ?? undefined,
          item.cabinet_longitude ?? undefined,
        );
        const times = [
          [Number(walk_minutes), 'мин пешком'],
          [Number(transit_minutes), 'мин на транспорте'],
        ] as const;
        return (
          <li key={name + ':' + index}>
            {lines.map(({ line, color }) => (
              <span
                key={line}
                className={styles.stationMark}
                style={{ borderInlineStartColor: color }}
                title={line}
                role="img"
                aria-label={line}
              >
                {line.startsWith('МЦД-') ? 'Д' + line.slice(4) : 'М'}
              </span>
            ))}
            {!lines.length && (
              <span className={styles.stationMark} aria-hidden="true">
                М
              </span>
            )}
            <span>{name.trim()}</span>
            {times.map(
              ([minutes, unit]) =>
                Number.isSafeInteger(minutes) &&
                minutes > 0 && (
                  <span key={unit} className={styles.metroTime}>
                    {minutes} {unit}
                  </span>
                ),
            )}
          </li>
        );
      })}
    </ul>
  );
}

function recordedListingStats(item: Props['items'][number]) {
  const metrics = [
    {
      Icon: Eye,
      label: 'Просмотры',
      value: item.recorded_views,
      period: 'Доступный период',
    },
    {
      Icon: MessageCircle,
      label: 'Отклики',
      value: item.lifetime_inquiries,
      period: 'За всё время',
    },
    {
      Icon: Heart,
      label: 'Добавления в избранное',
      value: item.recorded_favorite_additions,
      period: 'С начала учёта',
    },
    {
      Icon: Phone,
      label: 'Нажатия «Позвонить»',
      value: item.recorded_call_clicks,
      period: 'С начала учёта',
    },
  ].filter(
    (metric): metric is typeof metric & { value: number } =>
      metric.value != null,
  );
  if (!metrics.length) return undefined;
  return (
    <dl className={styles.recordedStats} aria-label="Статистика объявления">
      {metrics.map(({ Icon, label, value, period }) => (
        <div key={label}>
          <dt>
            <Icon size={16} aria-hidden="true" />
            {label}
            <small>{period}</small>
          </dt>
          <dd>{value.toLocaleString('ru-RU')}</dd>
        </div>
      ))}
    </dl>
  );
}

function recentListingStats(item: Props['items'][number], collapsed: boolean) {
  if (item.views == null || item.contact_reveals == null) return null;
  const counts = (
    <>
      Просмотры: {item.views}
      <br />
      Открытия телефона: {item.contact_reveals}
      {item.favorites != null && (
        <>
          <br />
          Сейчас в избранном: {item.favorites}
        </>
      )}
      {item.unique_contacts_today != null && (
        <>
          <br />
          Открыли номер сегодня (вошедшие пользователи):{' '}
          {item.unique_contacts_today}
        </>
      )}
    </>
  );
  return collapsed ? (
    <details>
      <summary>За 14 дней</summary>
      {counts}
    </details>
  ) : (
    <p>
      За 14 дней
      <br />
      {counts}
    </p>
  );
}

export default function SavedListingsList({
  headingRef,
  inventory = false,
  view = 'table',
  onViewChange,
  activeListingId,
  readOnly = false,
  promotion,
  items,
  loadFailed,
  checking,
  more,
  filters = '',
  filtersDisabled = false,
  onSearch,
  retryDisabled,
  openDisabled,
  draftHref,
  loadMoreDisabled,
  onRetry,
  onOpen,
  onActivity,
  onRenew,
  onDuplicate,
  onChangeStatus,
  onDelete,
  onBulkAction,
  onPriceChange,
  onLoadMore,
}: Props) {
  const draftContext = useContext(ListingDraftContext);
  const status = new URLSearchParams(filters).get('status');
  const drafts = !status || status === 'draft' ? draftContext : null;
  const listTitle = status === 'draft' ? 'Черновики' : 'Список объявлений';
  const [inventoryOpenedAt] = useState(() => Date.now());
  const [visibleCount, setVisibleCount] = useState(20);
  const [menuListingId, setMenuListingId] = useState<string | null>(null);
  const menuPrefix = useId();
  const [priceEditors, setPriceEditors] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectionResult, setSelectionResult] =
    useState<ListingSelectionResult | null>(null);
  const applyingSelection = useRef(false);
  const search = onSearch
    ? (value: string) =>
        onSearch(value, value === filters ? drafts?.onRetry : undefined)
    : undefined;
  const early =
    drafts?.drafts.map((record, index) => {
      const { id, form } = record;
      const name = draftName(form, drafts.categories, index);
      const address = form.address.trim() || form.locality.trim();
      const stepLabel = drafts.steps[form.step] ?? drafts.steps[0];
      const continueDisabled = openDisabled || drafts.disabled;
      return {
        id: 'form-' + id,
        name,
        dealType: form.deal,
        price:
          Number.isFinite(Number(form.price)) && Number(form.price) > 0
            ? form.price
            : null,
        area: form.attributes.area || null,
        floor: form.attributes.floor || null,
        status: 'draft',
        object: (
          <>
            <strong className={styles.objectName}>{name}</strong>
            {address && form.title.trim() && (
              <span className={styles.address}>{address}</span>
            )}
            <span className={styles.draftStep} id={'form-step-' + id}>
              Продолжить с шага «{stepLabel}»
            </span>
            {record.locallySaved ? (
              <small className={styles.draftTimestamp}>
                Сохранено в этом браузере
              </small>
            ) : (
              <DraftSavedAt value={record.updated_at} />
            )}
          </>
        ),
        actions: !readOnly && (
          <>
            {draftHref && !continueDisabled ? (
              <Link
                href={draftHref(id)}
                className={styles.continueDraft}
                aria-label={`Продолжить: ${name}`}
                aria-describedby={'form-step-' + id}
              >
                Продолжить
              </Link>
            ) : (
              <button
                type="button"
                className={styles.continueDraft}
                disabled={continueDisabled}
                aria-label={`Продолжить: ${name}`}
                aria-describedby={'form-step-' + id}
                onClick={() => drafts.onResume(record)}
              >
                Продолжить
              </button>
            )}
            <ListingRowMenu name={name} emphasizeTrigger>
              <RowAction
                menu
                icon="remove"
                title="Удалить черновик"
                name={name}
                disabled={continueDisabled}
                onClick={() => drafts.onRemove(record, name)}
              />
            </ListingRowMenu>
          </>
        ),
      };
    }) ?? [];
  // Finish the draft pages before revealing listings so later pages never move earlier rows.
  const availableListings = drafts?.more ? [] : items;
  const saved = availableListings.slice(
    0,
    Math.max(0, visibleCount - early.length),
  );
  const selectable =
    onBulkAction && !readOnly
      ? saved.filter((item) => item.version != null)
      : [];
  const selected = selectable.filter((item) => selectedIds.has(item.id));
  const selectionDisabled = openDisabled || checking || loadFailed;
  const disabledReasons: Partial<Record<ListingSelectionAction, string>> = {};
  if (
    !selected.some(
      (item) => item.status === 'published' && !item.publication_expired,
    )
  ) {
    disabledReasons.renew = 'Выберите хотя бы одно действующее объявление.';
  }
  if (
    !selected.some(
      (item) => item.status === 'published' || item.status === 'paused',
    )
  ) {
    disabledReasons.archive =
      'В архив можно перенести опубликованные или приостановленные объявления.';
  }
  function toggleSelection(id: string, checked: boolean) {
    setSelectionResult(null);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  async function applySelection(action: ListingSelectionAction) {
    if (
      !onBulkAction ||
      selectionDisabled ||
      applyingSelection.current ||
      selected.length === 0 ||
      disabledReasons[action]
    )
      return;
    applyingSelection.current = true;
    try {
      const result = await onBulkAction(
        action,
        selected.map((item) => item.id),
      );
      if (!result) return;
      setSelectionResult(result);
      setSelectedIds(
        new Set(
          result.items
            .filter((item) => item.outcome !== 'applied')
            .map((item) => item.id),
        ),
      );
    } finally {
      applyingSelection.current = false;
    }
  }
  const canShowMore =
    early.length + availableListings.length > visibleCount ||
    Boolean(drafts?.more) ||
    more;
  function showMore() {
    const nextCount = visibleCount + 20;
    if (drafts?.more && nextCount > early.length) {
      void drafts.onMore();
    } else if (
      !drafts?.more &&
      more &&
      nextCount > early.length + availableListings.length
    ) {
      onLoadMore();
    }
    setVisibleCount(nextCount);
  }
  return (
    <>
      {search &&
        (inventory && onViewChange ? (
          <InventoryListingFilters
            key={filters}
            filters={filters}
            disabled={filtersDisabled}
            onSearch={search}
            view={view}
            onViewChange={onViewChange}
          />
        ) : (
          <CabinetListingFilters
            key={filters}
            filters={filters}
            compact={inventory}
            disabled={filtersDisabled}
            onSearch={search}
          />
        ))}
      <h2 id="placement-report" ref={headingRef} tabIndex={-1}>
        {listTitle}
      </h2>
      {promotion && !readOnly && (
        <>
          {view === 'table' && (
            <p className={promotionStyles.balance}>
              Бонусный баланс{' '}
              <strong>{formatBonusCredits(promotion.balance)}</strong>{' '}
              <Link href={promotionTariffsPath}>Тарифы и подсказки</Link>
            </p>
          )}
          {promotion.notice && <p role="status">{promotion.notice}</p>}
        </>
      )}
      {drafts?.loading && <p role="status">Загружаем сохранённые формы…</p>}
      {drafts?.message && <p role="status">{drafts.message}</p>}
      {drafts?.failed && (
        <p role="status">
          Не удалось загрузить сохранённые формы.{' '}
          <button
            type="button"
            disabled={retryDisabled || drafts.disabled}
            onClick={() => void drafts.onRetry()}
          >
            Обновить черновики
          </button>
        </p>
      )}
      {loadFailed ? (
        <>
          <p role="status">Не удалось загрузить список объявлений.</p>
          <button
            type="button"
            disabled={retryDisabled}
            onClick={() => onRetry(drafts?.onRetry)}
          >
            Повторить загрузку объявлений
          </button>
        </>
      ) : (
        !saved.length &&
        !early.length &&
        !drafts?.loading &&
        !drafts?.failed &&
        !checking && (
          <p>
            {filters
              ? 'По этим фильтрам объявлений нет.'
              : 'Объявлений пока нет.'}
          </p>
        )
      )}
      {(selectable.length > 0 || selectionResult) && (
        <ListingSelectionToolbar
          visibleCount={selectable.length}
          selectedCount={selected.length}
          busy={selectionDisabled}
          disabledReasons={disabledReasons}
          result={selectionResult}
          onToggleAll={(checked) => {
            setSelectionResult(null);
            setSelectedIds(
              new Set(checked ? selectable.map((item) => item.id) : []),
            );
          }}
          onCancel={() => {
            setSelectionResult(null);
            setSelectedIds(new Set());
          }}
          onAction={(action) => void applySelection(action)}
        />
      )}
      <CabinetListingsTable
        inventory={inventory}
        layout={view}
        label={listTitle}
        rows={[
          ...early.slice(0, visibleCount),
          ...saved.map((item) => {
            const name = item.title || item.address || 'Без названия';
            const title =
              rowTitle(item.title, item.address ?? '', item.cabinet_locality) ||
              name;
            const address =
              item.address && addressKey(item.address) !== addressKey(title)
                ? item.address
                : null;
            const fees = inventory ? listingFees(item) : [];
            const pricePerArea = inventory ? pricePerSquareMetre(item) : null;
            const editable = [
              'draft',
              'published',
              'paused',
              'rejected',
            ].includes(item.status);
            const published = item.status === 'published';
            const placements =
              published && !item.publication_expired
                ? (promotion?.activePlacements(item.id) ?? [])
                : [];
            const canEdit = !readOnly && editable && item.status !== 'draft';
            const changePrice =
              !readOnly && editable && item.version != null && onPriceChange;
            const editingPrice = priceEditors.has(item.id);
            const menuId = menuPrefix + '-' + item.id;
            const showActivity =
              !readOnly &&
              item.status !== 'draft' &&
              item.canViewActivity &&
              onActivity;
            const recordedStats =
              item.status !== 'draft' ? recordedListingStats(item) : undefined;
            const hasMenu =
              changePrice ||
              showActivity ||
              published ||
              (!readOnly &&
                (item.status !== 'draft' ||
                  !!onDelete ||
                  (item.canDuplicate && onDuplicate)));
            const openCard = () => onOpen(item.id, item.status === 'draft');
            return {
              ...item,
              name,
              status: item.publication_expired ? 'expired' : item.status,
              dealType: item.deal_type,
              cover: item.cover_photo_id,
              ...(showActivity &&
                !openDisabled && {
                  openActivity: () => showActivity(item.id),
                }),
              ...(item.status !== 'draft' && {
                cardActivity: {
                  views: item.recorded_views ?? null,
                  callClicks: item.recorded_call_clicks ?? null,
                  inquiries: item.lifetime_inquiries ?? null,
                  favoriteAdditions: item.recorded_favorite_additions ?? null,
                },
                suggestRefreshing:
                  published &&
                  !item.publication_expired &&
                  item.recorded_views === 0 &&
                  (item.views ?? 0) === 0 &&
                  Boolean(
                    item.published_at &&
                    inventoryOpenedAt - Date.parse(item.published_at) >=
                      threeDaysMs,
                  ),
              }),
              promotionBadges: placements.length > 0 && (
                <>
                  {placements.map(({ kind }) => (
                    <span key={kind}>
                      {kind === 'highlight' ? 'Выделено цветом' : 'На витрине'}
                    </span>
                  ))}
                </>
              ),
              ...(inventory && { metro: rowMetro(item) }),
              priceDetails: (fees.length > 0 || pricePerArea) && (
                <ul
                  className={styles.feeList}
                  aria-label="Цена за площадь и условия"
                >
                  {pricePerArea && <li>{pricePerArea}</li>}
                  {fees.map((fee) => (
                    <li key={fee}>{fee}</li>
                  ))}
                </ul>
              ),
              highlighted: item.id === (menuListingId ?? activeListingId),
              ...(onBulkAction &&
                !readOnly &&
                item.version != null && {
                  selected: selectedIds.has(item.id),
                  selectionLabel: 'Выбрать: ' + name,
                  selectionDisabled,
                  onSelect: (checked: boolean) =>
                    toggleSelection(item.id, checked),
                }),
              ...(!readOnly &&
                !openDisabled && {
                  coverLabel: 'Открыть карточку: ' + name,
                  openCover: openCard,
                }),
              recordedStats: inventory ? recordedStats : undefined,
              statsSummary: (item.views != null ||
                item.contact_reveals != null) && (
                <>
                  {item.views != null && <span>Просмотры: {item.views}</span>}
                  {item.contact_reveals != null && (
                    <span>Открытия телефона: {item.contact_reveals}</span>
                  )}
                </>
              ),
              stats:
                item.views != null ||
                item.contact_reveals != null ||
                item.favorites != null ||
                item.unique_contacts_today != null ? (
                  <span className={styles.stats}>
                    {item.views != null && <span>Просмотры: {item.views}</span>}
                    {item.contact_reveals != null && (
                      <span>Открытия телефона: {item.contact_reveals}</span>
                    )}
                    {item.favorites != null && (
                      <span>Сейчас в избранном: {item.favorites}</span>
                    )}
                    {item.unique_contacts_today != null && (
                      <span>
                        Открыли номер сегодня (вошедшие пользователи):{' '}
                        {item.unique_contacts_today}
                      </span>
                    )}
                  </span>
                ) : null,
              object: (
                <>
                  {readOnly ? (
                    <strong>{title}</strong>
                  ) : (
                    <button
                      type="button"
                      aria-labelledby={'saved-title-' + item.id}
                      disabled={openDisabled}
                      onClick={openCard}
                      aria-describedby={
                        item.status === 'draft'
                          ? 'resume-' + item.id
                          : undefined
                      }
                    >
                      <span id={'saved-title-' + item.id}>{title}</span>
                      {item.status === 'draft' && (
                        <span
                          className={
                            view === 'grid' ? styles.draftHint : undefined
                          }
                          id={'resume-' + item.id}
                        >
                          {' '}
                          · Продолжить с шага «Фотографии и описание»
                        </span>
                      )}
                      {!inventory && address && (
                        <span style={{ display: 'block' }}>{address}</span>
                      )}
                    </button>
                  )}
                  {item.status === 'draft' && (
                    <DraftSavedAt value={item.updated_at} />
                  )}
                  {inventory && address && (
                    <span className={styles.address}>{address}</span>
                  )}
                  {item.representation !== undefined && (
                    <span>{item.representation}</span>
                  )}
                  {item.status === 'published' && (
                    <>
                      {view !== 'grid' && (
                        <PublicationDeadline publishedAt={item.published_at} />
                      )}
                      {view === 'table' &&
                        placements.map(({ kind, until }) => (
                          <small className={styles.address} key={kind}>
                            {kind === 'highlight'
                              ? 'Выделено до'
                              : 'На витрине до'}{' '}
                            <time dateTime={until}>
                              {formatPromotionDate(until)}
                            </time>
                          </small>
                        ))}
                    </>
                  )}
                  {!inventory &&
                    recentListingStats(item, Boolean(recordedStats))}
                </>
              ),
              priceEditor:
                editingPrice && changePrice && item.version != null ? (
                  <ListingRowPrice
                    name={name}
                    price={item.price}
                    version={item.version}
                    deal={item.deal_type}
                    disabled={openDisabled}
                    onClose={() => {
                      setPriceEditors((previous) => {
                        const next = new Set(previous);
                        next.delete(item.id);
                        return next;
                      });
                      document.getElementById(menuId)?.focus();
                    }}
                    onSave={(version, price) =>
                      changePrice(item.id, version, price)
                    }
                  />
                ) : null,
              actions: (
                <>
                  {!readOnly && item.status === 'draft' && (
                    <button
                      type="button"
                      className={styles.continueDraft}
                      disabled={openDisabled}
                      aria-label={`Продолжить: ${name}`}
                      aria-describedby={'resume-' + item.id}
                      onClick={() => onOpen(item.id, true)}
                    >
                      Продолжить
                    </button>
                  )}
                  {hasMenu && (
                    <ListingRowMenu
                      name={name}
                      triggerId={menuId}
                      emphasizeTrigger
                      onOpenChange={(open) => {
                        if (open) setMenuListingId(item.id);
                        else
                          setMenuListingId((active) =>
                            active === item.id ? null : active,
                          );
                      }}
                    >
                      {!readOnly && item.status !== 'draft' && (
                        <RowAction
                          menu
                          icon="open"
                          title="Открыть карточку"
                          name={name}
                          disabled={openDisabled}
                          onClick={openCard}
                        />
                      )}
                      {showActivity && (
                        <RowAction
                          menu
                          icon="activity"
                          title="Статистика объявления"
                          name={name}
                          disabled={openDisabled}
                          onClick={() => showActivity(item.id)}
                        />
                      )}
                      {canEdit && (
                        <RowAction
                          menu
                          icon="edit"
                          title="Редактировать"
                          name={name}
                          disabled={openDisabled}
                          onClick={() => onOpen(item.id, true)}
                        />
                      )}
                      {changePrice && (
                        <RowAction
                          menu
                          icon="price"
                          title="Изменить цену"
                          name={name}
                          disabled={openDisabled || editingPrice}
                          onClick={() =>
                            setPriceEditors((previous) =>
                              new Set(previous).add(item.id),
                            )
                          }
                        />
                      )}
                      {!readOnly && item.canDuplicate && onDuplicate && (
                        <RowAction
                          menu
                          icon="copy"
                          title="Дублировать"
                          name={name}
                          disabled={openDisabled}
                          onClick={() => onDuplicate(item.id)}
                        />
                      )}
                      {!readOnly &&
                        promotion &&
                        published &&
                        !item.publication_expired && (
                          <RowAction
                            menu
                            icon="promote"
                            title="Продвинуть"
                            name={name}
                            disabled={openDisabled}
                            onClick={() =>
                              promotion.open({ id: item.id, title: name })
                            }
                          />
                        )}
                      {!readOnly &&
                        promotion?.hasBump &&
                        published &&
                        !item.publication_expired && (
                          <RowAction
                            menu
                            icon="promote"
                            title="Поднять в поиске"
                            name={name}
                            disabled={openDisabled}
                            onClick={() =>
                              promotion.open(
                                { id: item.id, title: name },
                                'bump',
                              )
                            }
                          />
                        )}
                      {published && (
                        <RowAction
                          menu
                          icon="open"
                          title="Открыть в каталоге"
                          name={name}
                          disabled={openDisabled}
                          href={'/listings/' + item.id}
                        />
                      )}
                      {!readOnly &&
                        onRenew &&
                        published &&
                        !item.publication_expired && (
                          <RowAction
                            menu
                            icon="renew"
                            title="Обновить дату размещения"
                            name={name}
                            disabled={openDisabled}
                            onClick={() => onRenew(item.id)}
                          />
                        )}
                      {!readOnly && item.publication_expired && (
                        <RowAction
                          menu
                          icon="publish"
                          title="Опубликовать снова"
                          name={name}
                          disabled={openDisabled}
                          onClick={() => onOpen(item.id, true)}
                        />
                      )}
                      {!readOnly &&
                        onChangeStatus &&
                        item.status === 'archived' &&
                        item.can_restore_archive && (
                          <RowAction
                            menu
                            icon="publish"
                            title="Восстановить из архива"
                            name={name}
                            disabled={openDisabled}
                            onClick={() => onChangeStatus(item.id, 'paused')}
                          />
                        )}
                      {!readOnly && onChangeStatus && published && (
                        <RowAction
                          menu
                          icon="pause"
                          title="Снять с публикации"
                          name={name}
                          disabled={openDisabled}
                          onClick={() => onChangeStatus(item.id, 'paused')}
                        />
                      )}
                      {!readOnly &&
                        onChangeStatus &&
                        (published || item.status === 'paused') && (
                          <RowAction
                            menu
                            icon="archive"
                            title="Перенести в архив"
                            name={name}
                            disabled={openDisabled}
                            onClick={() => onChangeStatus(item.id, 'archived')}
                          />
                        )}
                      {!readOnly && onDelete && (
                        <RowAction
                          menu
                          icon="remove"
                          title="Удалить объявление"
                          name={name}
                          disabled={openDisabled}
                          onClick={() => onDelete(item.id)}
                        />
                      )}
                    </ListingRowMenu>
                  )}
                </>
              ),
            };
          }),
        ]}
      />
      {canShowMore && (
        <button
          type="button"
          disabled={loadMoreDisabled || drafts?.loading}
          onClick={showMore}
        >
          Показать ещё объявления
        </button>
      )}
    </>
  );
}
