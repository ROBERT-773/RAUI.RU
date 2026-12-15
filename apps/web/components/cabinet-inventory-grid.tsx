import {
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  Eye,
  Heart,
  ImageIcon,
  Lightbulb,
  MessageCircle,
  Phone,
} from 'lucide-react';
import ListingCardPhotos, { PhotoSelection } from './listing-card-photos';
import { motion, useReducedMotion } from 'motion/react';
import ViewTrend from './listing-view-trend';
import { listingFacts } from './listing-card-facts';
import { formatListingPrice } from '../lib/labels';
import type { CabinetListingRow } from './cabinet-listings-table';
import { listingStatusLabel } from './listing-editor-status';
import styles from './cabinet-inventory-grid.module.css';

const metricFormatter = new Intl.NumberFormat('ru-RU');

export function listingCounters(item: {
  views?: number;
  favorites?: number;
  contact_reveals?: number | null;
  recorded_views?: number | null;
  recorded_call_clicks?: number | null;
  lifetime_inquiries?: number | null;
  recorded_favorite_additions?: number | null;
}) {
  return {
    views: item.recorded_views ?? item.views ?? null,
    recentViews: item.recorded_views == null && item.views != null,
    callClicks: item.recorded_call_clicks ?? null,
    phoneReveals: item.contact_reveals ?? null,
    inquiries: item.lifetime_inquiries ?? null,
    favoriteAdditions: item.recorded_favorite_additions ?? null,
    favorites: item.favorites ?? null,
  };
}

export function ActivityButton({ row }: { row: CabinetListingRow }) {
  if (!row.openActivity || row.status === 'draft') return null;
  return (
    <button
      type="button"
      className={styles.activityButton}
      aria-label={'Открыть статистику: ' + (row.name || 'Объявление')}
      title="Статистика"
      aria-haspopup="dialog"
      onClick={row.openActivity}
    >
      <ChartNoAxesColumnIncreasing size={18} aria-hidden="true" />
      <span>Статистика</span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

export function CardActivity({
  row,
  summary = false,
}: {
  summary?: boolean;
  row: Pick<CabinetListingRow, 'cardActivity' | 'status'>;
}) {
  if (!row.cardActivity || row.status === 'draft') return null;
  const {
    views,
    recentViews,
    callClicks,
    phoneReveals,
    inquiries,
    favoriteAdditions,
    favorites,
  } = row.cardActivity;
  const showReveals = callClicks == null && phoneReveals != null;
  const metrics = [
    {
      label: 'Просмотры',
      name: 'Просмотры',
      period: recentViews ? 'За 14 дней' : 'Доступный период',
      value: views,
      Icon: Eye,
    },
    {
      label: showReveals ? 'Телефон' : 'Звонки',
      name: showReveals ? 'Открытия телефона' : 'Нажатия кнопки «Позвонить»',
      period: showReveals ? 'За 14 дней' : 'С начала учёта',
      value: callClicks ?? phoneReveals,
      Icon: Phone,
    },
    {
      label: 'Отклики',
      name: 'Отклики',
      period: 'За всё время',
      value: inquiries,
      Icon: MessageCircle,
    },
    {
      label: 'В избранном',
      name: favorites != null ? 'Сейчас в избранном' : 'Добавления в избранное',
      period: favorites != null ? 'Сейчас' : 'С начала учёта',
      value: favorites ?? favoriteAdditions,
      Icon: Heart,
    },
  ];
  const shown = summary
    ? metrics.filter(({ Icon }) => Icon !== MessageCircle)
    : metrics;
  if (shown.every(({ value }) => value == null)) return null;
  return (
    <dl
      className={styles.activity}
      data-card-activity
      aria-label="Статистика объявления"
    >
      {shown.map(({ label, name, period, value, Icon }) => (
        <div
          key={name}
          data-inquiries={Icon === MessageCircle || undefined}
          title={name + ' · ' + period}
        >
          <dt>
            <Icon size={18} aria-hidden="true" />
            <span aria-hidden="true" className={styles.metricName}>
              {label}
            </span>
            <span className={styles.metricHint}>
              {name} · {period}
            </span>
          </dt>
          <dd>
            {value == null ? (
              <abbr title="Нет данных">н/д</abbr>
            ) : (
              metricFormatter.format(value)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function CardSummary({
  row,
  compact = false,
}: {
  row: CabinetListingRow;
  compact?: boolean;
}) {
  return (
    <div className={styles.summary} data-compact={compact || undefined}>
      {row.daily_views && row.status !== 'draft' && (
        <ViewTrend daily={row.daily_views} compact={compact} />
      )}
      <CardActivity row={row} summary />
      <ActivityButton row={row} />
    </div>
  );
}

export function ListingBadge({ status }: { status: string }) {
  return (
    <span className={styles.status} data-status={status}>
      {listingStatusLabel(status)}
    </span>
  );
}

function Cover({ row }: { row: CabinetListingRow }) {
  const placeholder = (
    <span className={styles.coverPlaceholder}>
      <ImageIcon size={28} strokeWidth={1.6} aria-hidden="true" />
      Фото пока нет
    </span>
  );
  return (
    <div className={styles.media}>
      {row.cover ? (
        <ListingCardPhotos row={row} />
      ) : row.openCover ? (
        <button
          type="button"
          className={styles.coverButton}
          aria-label={row.coverLabel ?? 'Открыть карточку объявления'}
          onClick={row.openCover}
        >
          {placeholder}
        </button>
      ) : (
        placeholder
      )}
      <ListingBadge status={row.status} />
      <PhotoSelection row={row} />
      {row.promotionBadges && (
        <div className={styles.promotions}>{row.promotionBadges}</div>
      )}
    </div>
  );
}

export default function CabinetInventoryGrid({
  label,
  rows,
}: {
  label: string;
  rows: CabinetListingRow[];
}) {
  const reduceMotion = useReducedMotion();
  return (
    <ul className={styles.grid} aria-label={label} role="list">
      {rows.map((row) => {
        const { deal, rooms, total, living, floor } = listingFacts(row);
        const details = [
          deal,
          rooms && (rooms === 'Студия' ? rooms : rooms + ' комн.'),
          floor,
        ].filter(Boolean);
        const area = [
          total && 'Общая ' + total,
          living && 'Жилая ' + living,
        ].filter(Boolean);
        return (
          <li key={row.id} className={styles.item}>
            <motion.article
              whileHover={reduceMotion ? {} : { y: -4 }}
              transition={{ type: 'spring', stiffness: 350, damping: 29 }}
              className={styles.card}
              data-listing-row
              data-selected={row.selected || undefined}
              data-highlighted={row.highlighted || undefined}
              aria-label={row.name}
            >
              <Cover row={row} />
              <div className={styles.body}>
                <div className={styles.cardDetails}>
                  <strong className={styles.price}>
                    {row.price != null
                      ? formatListingPrice(row.price, row.dealType ?? '', 2)
                      : 'Цена не указана'}
                  </strong>
                  {row.priceEditor}
                  <div className={styles.identity}>{row.object}</div>
                  {row.representation &&
                    (row.status === 'draft' ||
                      row.representation !== 'От своего имени') && (
                      <span className={styles.details}>
                        {row.representation}
                      </span>
                    )}
                  {details.length > 0 && (
                    <p className={styles.details}>{details.join(' · ')}</p>
                  )}
                  {area.length > 0 && (
                    <p className={styles.details}>{area.join(' · ')}</p>
                  )}
                  {row.metro}
                  {(row.priceDetails || row.commission) && (
                    <div className={styles.terms}>
                      {row.commission && (
                        <div className={styles.fee}>{row.commission}</div>
                      )}
                      {row.priceDetails}
                    </div>
                  )}
                  {row.dates && <div className={styles.dates}>{row.dates}</div>}
                  {row.suggestRefreshing && (
                    <p className={styles.refreshHint}>
                      <Lightbulb size={15} aria-hidden="true" />
                      Пора обновить фото или цену
                    </p>
                  )}
                </div>
                {(row.cardActivity || row.openActivity || row.actions) && (
                  <div className={styles.controls}>
                    <CardSummary row={row} />
                    <div className={styles.actionLine}>
                      {row.actions && (
                        <div className={styles.actions}>{row.actions}</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.article>
          </li>
        );
      })}
    </ul>
  );
}
