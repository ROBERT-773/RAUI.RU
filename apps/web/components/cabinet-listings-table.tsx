import type { ReactNode } from 'react';
import Image from 'next/image';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { listingStatusLabel } from './listing-editor-status';
import CabinetInventoryGrid, {
  ActivityButton,
  CardActivity,
} from './cabinet-inventory-grid';
import styles from './cabinet-listings-table.module.css';

export type CabinetListingRow = {
  id: string;
  object: ReactNode;
  cover?: string | null | undefined;
  coverLabel?: string;
  openCover?: () => void;
  openActivity?: () => void;
  highlighted?: boolean;
  selected?: boolean;
  onSelect?: (selected: boolean) => void;
  selectionLabel?: string;
  selectionDisabled?: boolean;
  metro?: ReactNode;
  stats?: ReactNode;
  statsSummary?: ReactNode;
  recordedStats?: ReactNode;
  cardActivity?: {
    views: number | null;
    callClicks: number | null;
    inquiries: number | null;
    favoriteAdditions: number | null;
  };
  suggestRefreshing?: boolean;
  promotionBadges?: ReactNode;
  name?: string;
  price?: string | null | undefined;
  dealType?: string | undefined;
  area?: string | null | undefined;
  floor?: string | null | undefined;
  status: string;
  actions?: ReactNode;
  priceDetails?: ReactNode;
  priceEditor?: ReactNode;
};
type Row = CabinetListingRow;

function RowControls({ row }: { row: Row }) {
  const {
    cover,
    coverLabel,
    openCover,
    onSelect,
    selected,
    selectionDisabled,
    selectionLabel,
  } = row;
  const thumbnail = cover && (
    <Image
      unoptimized
      className={styles.cover}
      src={'/api/v1/media/' + encodeURIComponent(cover) + '/small'}
      alt=""
      width={80}
      height={64}
    />
  );
  return (
    <>
      {onSelect && (
        <label className={styles.selection}>
          <input
            type="checkbox"
            aria-label={selectionLabel ?? 'Выбрать объявление'}
            checked={selected ?? false}
            disabled={selectionDisabled}
            onChange={(event) => onSelect(event.currentTarget.checked)}
          />
        </label>
      )}
      {thumbnail && openCover ? (
        <button
          className={styles.coverButton}
          type="button"
          aria-label={coverLabel ?? 'Открыть карточку объявления'}
          onClick={openCover}
        >
          {thumbnail}
        </button>
      ) : (
        thumbnail
      )}
    </>
  );
}

export default function CabinetListingsTable({
  label,
  rows,
  inventory = false,
  layout = 'table',
}: {
  label: string;
  rows: Row[];
  inventory?: boolean;
  layout?: 'table' | 'grid';
}) {
  if (!rows.length) return null;
  if (layout === 'grid')
    return <CabinetInventoryGrid label={label} rows={rows} />;
  if (inventory)
    return (
      <table
        className={`${styles.inventory}${rows.some((row) => row.onSelect || row.status === 'draft') ? ' ' + styles.inventoryCards : ''}`}
        aria-label={label}
      >
        {rows.some((row) => row.status !== 'draft') && (
          <thead>
            <tr>
              <th scope="col">Объект</th>
              <th scope="col">Цена и статус</th>
              <th scope="col">
                {rows.some((row) => row.recordedStats)
                  ? 'Статистика'
                  : 'За 14 дней'}
              </th>
              <th scope="col">Действия</th>
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row) => {
            const details = [
              dealLabel(row.dealType ?? ''),
              row.area && row.area + ' м²',
              row.floor && 'Этаж ' + row.floor,
            ].filter(Boolean);
            if (row.status === 'draft') {
              return (
                <tr
                  key={row.id}
                  className={styles.draftRow}
                  data-highlighted={row.highlighted || undefined}
                  data-selected={(row.onSelect && row.selected) || undefined}
                >
                  <td colSpan={4}>
                    <div className={styles.draftCard}>
                      <div className={styles.object}>
                        <RowControls row={row} />
                        <div className={styles.identity}>
                          <small className={styles.draftStatus}>
                            {listingStatusLabel(row.status)}
                          </small>
                          {row.object}
                          {row.metro && (
                            <div className={styles.metro}>{row.metro}</div>
                          )}
                          {details.length > 0 && (
                            <span>{details.join(' · ')}</span>
                          )}
                          {row.price != null && (
                            <strong>
                              {formatListingPrice(
                                row.price,
                                row.dealType ?? '',
                              )}
                            </strong>
                          )}
                          {row.priceDetails}
                          {row.priceEditor}
                        </div>
                      </div>
                      <div
                        className={`${styles.rowActions} ${styles.draftCardActions}`}
                      >
                        {row.actions}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            }
            return (
              <tr
                key={row.id}
                className={row.onSelect ? styles.selectable : undefined}
                data-highlighted={row.highlighted || undefined}
                data-selected={(row.onSelect && row.selected) || undefined}
              >
                <td>
                  <div className={styles.object}>
                    <RowControls row={row} />
                    <div className={styles.identity}>
                      {row.object}
                      {row.metro && (
                        <div className={styles.metro}>{row.metro}</div>
                      )}
                      {details.length > 0 && <span>{details.join(' · ')}</span>}
                    </div>
                  </div>
                </td>
                <td
                  className={row.onSelect ? styles.inventoryPrice : undefined}
                >
                  <strong>
                    {row.price == null
                      ? '—'
                      : formatListingPrice(row.price, row.dealType ?? '')}
                  </strong>
                  <span className={styles.badge} data-status={row.status}>
                    {listingStatusLabel(row.status)}
                  </span>
                  {row.onSelect && row.priceDetails && (
                    <div className={styles.priceDetails}>
                      {row.priceDetails}
                    </div>
                  )}
                  {row.priceEditor}
                </td>
                <td
                  className={styles.figures}
                  data-recorded={row.recordedStats ? true : undefined}
                >
                  {row.recordedStats ?? (
                    <>
                      <span className={styles.period}>За 14 дней</span>
                      <div className={styles.fullFigures}>
                        {row.stats ?? '—'}
                      </div>
                      {row.onSelect && row.statsSummary && (
                        <div className={styles.statsSummary}>
                          {row.statsSummary}
                        </div>
                      )}
                      {row.stats && (
                        <details className={styles.mobileFigures}>
                          <summary>Статистика</summary>
                          {row.stats}
                        </details>
                      )}
                    </>
                  )}
                  <ActivityButton row={row} />
                </td>
                <td>
                  <div className={styles.rowActions}>{row.actions}</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  const hasActions = rows.some((row) => row.actions != null);
  const cardLayout =
    hasActions || rows.some((row) => row.cover || row.onSelect);
  return (
    <div className={styles.container}>
      <table
        className={`${styles.table} ${cardLayout ? styles.actionTable : ''}`}
        aria-label={label}
      >
        <thead>
          <tr>
            <th scope="col">Объект и адрес</th>
            <th scope="col" className={styles.detail}>
              Сделка
            </th>
            <th scope="col" className={styles.detail}>
              Площадь, м²
            </th>
            <th scope="col" className={styles.detail}>
              Этаж
            </th>
            <th scope="col">
              Цена<span className={styles.compactStatus}> и статус</span>
            </th>
            <th scope="col" className={styles.statusColumn}>
              Статус
            </th>
            {hasActions && (
              <th scope="col" className={styles.actionsColumn}>
                Действия
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const deal = dealLabel(row.dealType ?? '') ?? '—';
            const hasControls = row.cover || row.onSelect;
            return (
              <tr
                key={row.id}
                data-highlighted={row.highlighted || undefined}
                data-selected={(row.onSelect && row.selected) || undefined}
              >
                <td className={hasControls ? styles.leadCell : undefined}>
                  {hasControls ? (
                    <div className={styles.object}>
                      <RowControls row={row} />
                      <div className={styles.identity}>{row.object}</div>
                    </div>
                  ) : (
                    row.object
                  )}
                  {row.cardActivity && row.status !== 'draft' && (
                    <div className={styles.activityLine}>
                      {Object.values(row.cardActivity).some(
                        (value) => value != null,
                      ) && <CardActivity row={row} />}
                      <ActivityButton row={row} />
                    </div>
                  )}
                  <details className={styles.mobile}>
                    <summary>Параметры</summary>
                    <span>{deal}</span>
                    <span>Площадь: {row.area ? row.area + ' м²' : '—'}</span>
                    <span>Этаж: {row.floor ?? '—'}</span>
                  </details>
                </td>
                <td className={styles.detail}>{deal}</td>
                <td className={styles.detail}>{row.area ?? '—'}</td>
                <td className={styles.detail}>{row.floor ?? '—'}</td>
                <td>
                  {row.price == null
                    ? '—'
                    : formatListingPrice(row.price, row.dealType ?? '')}
                  {row.priceEditor}
                  <span className={styles.compactStatus}>
                    <span className={styles.badge} data-status={row.status}>
                      {listingStatusLabel(row.status)}
                    </span>
                  </span>
                </td>
                <td className={styles.statusColumn}>
                  <span className={styles.badge} data-status={row.status}>
                    {listingStatusLabel(row.status)}
                  </span>
                </td>
                {hasActions && (
                  <td className={styles.actionsColumn}>
                    <div className={styles.rowActions}>{row.actions}</div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
