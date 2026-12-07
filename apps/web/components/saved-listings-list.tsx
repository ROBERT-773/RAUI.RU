import CabinetListingsTable from './cabinet-listings-table';
import Link from 'next/link';
import styles from './cabinet-listings-table.module.css';
import { useContext, useState, type Ref } from 'react';
import CabinetListingFilters from './cabinet-listing-filters';
import {
  DraftSavedAt,
  draftName,
  ListingDraftContext,
} from './listing-form-drafts';
import PublicationDeadline from './publication-deadline';
import { RowAction } from './listing-row-actions';
import ListingRowPrice from './listing-row-price';
import {
  formatBonusCredits,
  formatPromotionDate,
  type ListingPromotionControls,
} from './listing-promotion';
import promotionStyles from './listing-promotion.module.css';
import { promotionTariffsPath } from '../lib/promotion-tariffs';

type Props = {
  headingRef?: Ref<HTMLHeadingElement>;
  inventory?: boolean;
  readOnly?: boolean;
  promotion?: ListingPromotionControls | undefined;
  items: {
    id: string;
    title: string;
    status: string;
    publication_expired?: boolean;
    address?: string | undefined;
    price?: string | null | undefined;
    area?: string | null | undefined;
    floor?: string | null | undefined;
    deal_type?: string | undefined;
    representation?: string | undefined;
    published_at?: string | null | undefined;
    updated_at?: string | undefined;
    views?: number;
    contact_reveals?: number;
    favorites?: number;
    unique_contacts_today?: number;
    version?: number;
    cover_photo_id?: string | null;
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
  onRenew?: (id: string) => void;
  onChangeStatus?: (id: string, status: 'paused' | 'archived') => void;
  onDelete?: (id: string) => void;
  onPriceChange?: (
    id: string,
    version: number,
    price: number,
  ) => Promise<boolean>;
  onLoadMore: (reloadDrafts?: () => Promise<void>) => void;
};

export default function SavedListingsList({
  headingRef,
  inventory = false,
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
  onRenew,
  onChangeStatus,
  onDelete,
  onPriceChange,
  onLoadMore,
}: Props) {
  const draftContext = useContext(ListingDraftContext);
  const status = new URLSearchParams(filters).get('status');
  const drafts = !status || status === 'draft' ? draftContext : null;
  const listTitle = status === 'draft' ? 'Черновики' : 'Список объявлений';
  const [visibleCount, setVisibleCount] = useState(20);
  const early =
    drafts?.drafts.map((record, index) => {
      const { id, form } = record;
      const name = draftName(form, drafts.categories, index);
      const address = form.address.trim() || form.locality.trim();
      const stepLabel = drafts.steps[form.step] ?? drafts.steps[0];
      const continueDisabled = openDisabled || drafts.disabled;
      return {
        id: 'form-' + id,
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
            <RowAction
              icon="remove"
              title="Удалить черновик"
              name={name}
              disabled={openDisabled || drafts.disabled}
              onClick={() => drafts.onRemove(record, name)}
            />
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
      {onSearch && (
        <CabinetListingFilters
          key={filters}
          filters={filters}
          disabled={filtersDisabled}
          onSearch={(value) =>
            onSearch(value, value === filters ? drafts?.onRetry : undefined)
          }
        />
      )}
      <h2 id="placement-report" ref={headingRef} tabIndex={-1}>
        {listTitle}
      </h2>
      {promotion && !readOnly && (
        <>
          <p className={promotionStyles.balance}>
            Бонусный баланс{' '}
            <strong>{formatBonusCredits(promotion.balance)}</strong>{' '}
            <Link href={promotionTariffsPath}>Тарифы и подсказки</Link>
          </p>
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
      <CabinetListingsTable
        inventory={inventory}
        label={listTitle}
        rows={[
          ...early.slice(0, visibleCount),
          ...saved.map((item) => {
            const name = item.title || item.address || 'Без названия';
            const editable = [
              'draft',
              'published',
              'paused',
              'rejected',
            ].includes(item.status);
            return {
              ...item,
              status: item.publication_expired ? 'expired' : item.status,
              dealType: item.deal_type,
              cover: item.cover_photo_id,
              stats:
                item.views != null && item.contact_reveals != null ? (
                  <span className={styles.stats}>
                    <span>Просмотры: {item.views}</span>
                    <span>Запросы контактов: {item.contact_reveals}</span>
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
                    <strong>{name}</strong>
                  ) : (
                    <button
                      type="button"
                      aria-labelledby={'saved-title-' + item.id}
                      disabled={openDisabled}
                      onClick={() => onOpen(item.id, item.status === 'draft')}
                      aria-describedby={
                        item.status === 'draft'
                          ? 'resume-' + item.id
                          : undefined
                      }
                    >
                      <span id={'saved-title-' + item.id}>{name}</span>
                      {item.status === 'draft' && (
                        <span id={'resume-' + item.id}>
                          {' '}
                          · Продолжить с шага «Фотографии и описание»
                        </span>
                      )}
                      {!inventory && item.address && item.title && (
                        <span style={{ display: 'block' }}>{item.address}</span>
                      )}
                    </button>
                  )}
                  {item.status === 'draft' && (
                    <DraftSavedAt value={item.updated_at} />
                  )}
                  {inventory && item.address && item.title && (
                    <span className={styles.address}>{item.address}</span>
                  )}
                  {item.representation !== undefined && (
                    <span>{item.representation}</span>
                  )}
                  {item.status === 'published' && (
                    <>
                      <PublicationDeadline publishedAt={item.published_at} />
                      {!item.publication_expired &&
                        promotion
                          ?.activePlacements(item.id)
                          .map(({ kind, until }) => (
                            <small className={styles.address} key={kind}>
                              {kind === 'highlight'
                                ? 'Выделено до'
                                : 'На витрине до'}{' '}
                              <time dateTime={until}>
                                {formatPromotionDate(until)}
                              </time>
                            </small>
                          ))}
                      {!readOnly && onRenew && (
                        <button
                          type="button"
                          disabled={openDisabled}
                          onClick={() => onRenew(item.id)}
                        >
                          Продлить на 30 дней
                        </button>
                      )}
                    </>
                  )}
                  {item.publication_expired && !readOnly && (
                    <button
                      type="button"
                      disabled={openDisabled}
                      onClick={() => onOpen(item.id, true)}
                    >
                      Опубликовать снова
                    </button>
                  )}
                  {!inventory &&
                    item.views != null &&
                    item.contact_reveals != null && (
                      <p>
                        За 14 дней
                        <br />
                        Просмотры: {item.views}
                        <br />
                        Запросы контактов: {item.contact_reveals}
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
                      </p>
                    )}
                </>
              ),
              priceEditor:
                !readOnly &&
                editable &&
                onPriceChange &&
                item.version != null ? (
                  <ListingRowPrice
                    name={name}
                    price={item.price}
                    version={item.version}
                    deal={item.deal_type}
                    disabled={openDisabled}
                    onSave={(version, price) =>
                      onPriceChange(item.id, version, price)
                    }
                  />
                ) : null,
              actions: (
                <>
                  {!readOnly &&
                    promotion &&
                    item.status === 'published' &&
                    !item.publication_expired && (
                      <RowAction
                        icon="promote"
                        title="Продвинуть"
                        name={name}
                        disabled={openDisabled}
                        onClick={() =>
                          promotion.open({ id: item.id, title: name })
                        }
                      />
                    )}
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
                  {!readOnly && editable && item.status !== 'draft' && (
                    <RowAction
                      icon="edit"
                      title="Редактировать"
                      name={name}
                      disabled={openDisabled}
                      onClick={() => onOpen(item.id, true)}
                    />
                  )}
                  {item.status === 'published' && (
                    <RowAction
                      icon="open"
                      title="Открыть в каталоге"
                      name={name}
                      disabled={openDisabled}
                      href={'/listings/' + item.id}
                    />
                  )}
                  {!readOnly &&
                    onChangeStatus &&
                    item.status === 'published' && (
                      <RowAction
                        icon="pause"
                        title="Снять с публикации"
                        name={name}
                        disabled={openDisabled}
                        onClick={() => onChangeStatus(item.id, 'paused')}
                      />
                    )}
                  {!readOnly && onChangeStatus && item.status === 'paused' && (
                    <RowAction
                      icon="archive"
                      title="В архив"
                      name={name}
                      disabled={openDisabled}
                      onClick={() => onChangeStatus(item.id, 'archived')}
                    />
                  )}
                  {!readOnly && onDelete && (
                    <RowAction
                      icon="remove"
                      title="Удалить объявление"
                      name={name}
                      disabled={openDisabled}
                      onClick={() => onDelete(item.id)}
                    />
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
