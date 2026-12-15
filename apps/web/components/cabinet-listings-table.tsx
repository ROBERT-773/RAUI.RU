import type { ReactNode } from 'react';
import { ImageIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import ListingCardPhotos, { PhotoSelection } from './listing-card-photos';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { listingStatusLabel } from './listing-editor-status';
import CabinetInventoryGrid, {
  CardSummary,
  ListingBadge,
} from './cabinet-inventory-grid';
import styles from './cabinet-listings-table.module.css';
import list from './listing-list-view.module.css';
import { listingFacts } from './listing-card-facts';

export type CabinetListingRow = {
  id: string;
  object: ReactNode;
  cover?: string | null | undefined;
  photoIds?: string[] | undefined;
  daily_views?: number[] | null;
  coverLabel?: string;
  openCover?: () => void;
  openActivity?: () => void;
  highlighted?: boolean;
  selected?: boolean;
  onSelect?: (selected: boolean) => void;
  selectionLabel?: string;
  selectionDisabled?: boolean;
  metro?: ReactNode;
  dates?: ReactNode;
  promotions?: ReactNode;
  commission?: ReactNode;
  representation?: string | undefined;
  rooms?: string | null | undefined;
  floors?: string | null | undefined;
  living_area?: string | null | undefined;
  cardActivity?: {
    views: number | null;
    callClicks: number | null;
    recentViews?: boolean;
    phoneReveals?: number | null;
    inquiries: number | null;
    favoriteAdditions: number | null;
    favorites?: number | null;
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
  const { cover, onSelect, selected, selectionDisabled, selectionLabel } = row;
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
      {cover && (
        <div className={styles.cover}>
          <ListingCardPhotos row={row} />
        </div>
      )}
    </>
  );
}

function ListingListView({ label, rows }: { label: string; rows: Row[] }) {
  const reduceMotion = useReducedMotion();
  const hasFees = rows.some((row) => row.commission);
  return (
    <div className={list.viewport}>
      <table
        className={list.list}
        aria-label={label}
        data-fees={hasFees || undefined}
      >
        <thead>
          <tr>
            <th scope="col" className={list.object}>
              Объект
            </th>
            <th scope="col" className={list.deal}>
              Тип
            </th>
            <th scope="col" className={list.area}>
              Площадь (м²)
            </th>
            <th scope="col" className={list.rooms}>
              Комнаты
            </th>
            <th scope="col" className={list.floor}>
              Этаж
            </th>
            <th scope="col" className={list.price}>
              Цена
            </th>
            {hasFees && (
              <th scope="col" className={list.fee}>
                Комиссия
              </th>
            )}
            <th scope="col" className={list.actions}>
              Действия
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const facts = listingFacts(row);
            return (
              <motion.tr
                whileHover={reduceMotion ? {} : { y: -3 }}
                transition={{ type: 'spring', stiffness: 350, damping: 29 }}
                key={row.id}
                data-selected={(row.onSelect && row.selected) || undefined}
                data-highlighted={row.highlighted || undefined}
              >
                <td className={list.object}>
                  <div className={list.lead}>
                    <div className={list.preview}>
                      <div className={list.photo}>
                        <PhotoSelection row={row} />
                        {row.cover ? (
                          <ListingCardPhotos row={row} />
                        ) : (
                          <ImageIcon aria-label="Без фотографии" size={24} />
                        )}
                      </div>
                      <ListingBadge status={row.status} />
                    </div>
                    <div className={list.identity}>
                      {row.object}
                      {row.metro}
                      <div className={list.dates}>
                        {row.dates}
                        {row.promotions}
                      </div>
                      <div className={list.counters}>
                        <CardSummary row={row} compact />
                      </div>
                    </div>
                  </div>
                </td>
                <td className={list.deal}>
                  {facts.deal || 'Не указана'}
                  {row.representation &&
                    (row.status === 'draft' ||
                      row.representation !== 'От своего имени') && (
                      <small>{row.representation}</small>
                    )}
                </td>
                <td className={list.area}>
                  {facts.total || 'Не указана'}
                  {facts.living && <small>Жилая {facts.living}</small>}
                </td>
                <td
                  className={list.rooms}
                  data-count={
                    (facts.rooms && facts.rooms !== 'Студия') || undefined
                  }
                >
                  {facts.rooms || 'Нет данных'}
                </td>
                <td className={list.floor}>{facts.floor || 'Нет данных'}</td>
                <td className={list.price}>
                  <strong>
                    {row.price == null
                      ? 'Цена не указана'
                      : formatListingPrice(row.price, row.dealType ?? '', 2)}
                  </strong>
                  {row.priceDetails}
                  {row.priceEditor}
                </td>
                {hasFees && (
                  <td
                    className={list.fee}
                    data-empty={!row.commission || undefined}
                  >
                    {row.commission || 'Не указана'}
                  </td>
                )}
                <td className={list.actions}>
                  <div className={list.toolbar}>{row.actions}</div>
                </td>
              </motion.tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
  if (inventory) return <ListingListView rows={rows} label={label} />;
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
            <th scope="col" className={styles.priceColumn}>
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
            const deal = dealLabel(row.dealType ?? '') ?? 'Сделка не указана';
            const area = listingFacts(row).total;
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
                      <CardSummary row={row} />
                    </div>
                  )}
                  <details className={styles.mobile}>
                    <summary>Параметры</summary>
                    <span>{deal}</span>
                    {area && <span>Площадь: {area}</span>}
                    {row.floor && <span>Этаж: {row.floor}</span>}
                  </details>
                </td>
                <td className={styles.detail}>{deal}</td>
                <td className={styles.detail}>{area || 'Не указана'}</td>
                <td className={styles.detail}>{row.floor || 'Нет данных'}</td>
                <td className={styles.priceColumn}>
                  {row.price == null
                    ? 'Цена не указана'
                    : formatListingPrice(row.price, row.dealType ?? '', 2)}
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
