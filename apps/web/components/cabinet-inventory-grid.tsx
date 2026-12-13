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
import Image from 'next/image';
import { dealLabel, formatListingPrice } from '../lib/labels';
import type { CabinetListingRow } from './cabinet-listings-table';
import { listingStatusLabel } from './listing-editor-status';
import styles from './cabinet-inventory-grid.module.css';

const metricFormatter = new Intl.NumberFormat('ru-RU');

export function ActivityButton({ row }: { row: CabinetListingRow }) {
  if (!row.openActivity || row.status === 'draft') return null;
  return (
    <button
      type="button"
      className={styles.activityButton}
      aria-label={'Открыть статистику: ' + (row.name || 'Объявление')}
      aria-haspopup="dialog"
      onClick={row.openActivity}
    >
      <ChartNoAxesColumnIncreasing size={18} aria-hidden="true" />
      Статистика
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

export function CardActivity({ row }: { row: CabinetListingRow }) {
  if (!row.cardActivity || row.status === 'draft') return null;
  const { views, callClicks, inquiries, favoriteAdditions } = row.cardActivity;
  const metrics = [
    { name: 'Просмотры', period: 'Доступный период', value: views, Icon: Eye },
    {
      name: 'Нажатия кнопки «Позвонить»',
      period: 'С начала учёта',
      value: callClicks,
      Icon: Phone,
    },
    {
      name: 'Отклики',
      period: 'За всё время',
      value: inquiries,
      Icon: MessageCircle,
    },
    {
      name: 'Добавления в избранное',
      period: 'С начала учёта',
      value: favoriteAdditions,
      Icon: Heart,
    },
  ];
  return (
    <dl className={styles.activity} aria-label="Статистика объявления">
      {metrics.map(({ name, period, value, Icon }) => (
        <div key={name} title={name + ' · ' + period}>
          <dt>
            <Icon size={18} aria-hidden="true" />
            <span className={styles.metricName}>{name}</span>
          </dt>
          <dd>
            {value == null ? (
              <abbr title="Нет данных">—</abbr>
            ) : (
              metricFormatter.format(value)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function cardStatus(status: string) {
  if (status === 'published') return 'Активно';
  return listingStatusLabel(status);
}

function Cover({ row }: { row: CabinetListingRow }) {
  const photo = row.cover ? (
    <Image
      unoptimized
      className={styles.image}
      src={'/api/v1/media/' + encodeURIComponent(row.cover) + '/small'}
      alt=""
      width={480}
      height={300}
    />
  ) : (
    <span className={styles.coverPlaceholder}>
      <ImageIcon size={28} strokeWidth={1.6} aria-hidden="true" />
      Фото пока нет
    </span>
  );
  return (
    <div className={styles.media}>
      {row.openCover ? (
        <button
          type="button"
          className={styles.coverButton}
          aria-label={row.coverLabel ?? 'Открыть карточку объявления'}
          onClick={row.openCover}
        >
          {photo}
        </button>
      ) : (
        photo
      )}
      <span className={styles.status} data-status={row.status}>
        {cardStatus(row.status)}
      </span>
      {row.onSelect && (
        <label className={styles.select}>
          <input
            type="checkbox"
            aria-label={row.selectionLabel ?? 'Выбрать объявление'}
            checked={row.selected ?? false}
            disabled={row.selectionDisabled}
            onChange={(event) => row.onSelect?.(event.currentTarget.checked)}
          />
        </label>
      )}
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
  return (
    <ul className={styles.grid} aria-label={label} role="list">
      {rows.map((row) => {
        const details = [
          dealLabel(row.dealType ?? ''),
          row.area && row.area + ' м²',
          row.floor && 'Этаж ' + row.floor,
        ].filter(Boolean);
        return (
          <li key={row.id} className={styles.item}>
            <article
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
                      ? formatListingPrice(row.price, row.dealType ?? '')
                      : 'Цена не указана'}
                  </strong>
                  {row.priceEditor}
                  <div className={styles.identity}>{row.object}</div>
                  {details.length > 0 && (
                    <p className={styles.details}>{details.join(' · ')}</p>
                  )}
                  {row.metro}
                  {row.suggestRefreshing && (
                    <p className={styles.refreshHint}>
                      <Lightbulb size={15} aria-hidden="true" />
                      Пора обновить фото или цену
                    </p>
                  )}
                </div>
                {(row.cardActivity || row.openActivity || row.actions) && (
                  <div className={styles.controls}>
                    <CardActivity row={row} />
                    <div className={styles.actionLine}>
                      <ActivityButton row={row} />
                      {row.actions && (
                        <div className={styles.actions}>{row.actions}</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
