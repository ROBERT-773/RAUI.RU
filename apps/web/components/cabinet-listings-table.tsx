import type { ReactNode } from 'react';
import Image from 'next/image';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { listingStatusLabel } from './listing-editor-status';
import styles from './cabinet-listings-table.module.css';

type Row = {
  id: string;
  object: ReactNode;
  cover?: string | null | undefined;
  stats?: ReactNode;
  price?: string | null | undefined;
  dealType?: string | undefined;
  area?: string | null | undefined;
  floor?: string | null | undefined;
  status: string;
  actions?: ReactNode;
  priceEditor?: ReactNode;
};

export default function CabinetListingsTable({
  label,
  rows,
  inventory = false,
}: {
  label: string;
  rows: Row[];
  inventory?: boolean;
}) {
  if (!rows.length) return null;
  if (inventory)
    return (
      <table className={styles.inventory} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Объект</th>
            <th scope="col">Цена и статус</th>
            <th scope="col">За 14 дней</th>
            <th scope="col">Действия</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const details = [
              dealLabel(row.dealType ?? ''),
              row.area && row.area + ' м²',
              row.floor && 'Этаж ' + row.floor,
            ].filter(Boolean);
            return (
              <tr key={row.id}>
                <td>
                  <div className={styles.object}>
                    {row.cover && (
                      <Image
                        unoptimized
                        className={styles.cover}
                        src={'/api/v1/media/' + row.cover + '/small'}
                        alt=""
                        width={80}
                        height={64}
                      />
                    )}
                    <div className={styles.identity}>
                      {row.object}
                      {details.length > 0 && <span>{details.join(' · ')}</span>}
                    </div>
                  </div>
                </td>
                <td>
                  <strong>
                    {row.price == null
                      ? '—'
                      : formatListingPrice(row.price, row.dealType ?? '')}
                  </strong>
                  <span className={styles.badge} data-status={row.status}>
                    {listingStatusLabel(row.status)}
                  </span>
                  {row.priceEditor}
                </td>
                <td className={styles.figures}>
                  <span className={styles.period}>За 14 дней</span>
                  <div className={styles.fullFigures}>{row.stats ?? '—'}</div>
                  {row.stats && (
                    <details className={styles.mobileFigures}>
                      <summary>Статистика</summary>
                      {row.stats}
                    </details>
                  )}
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
  return (
    <div className={styles.container}>
      <table
        className={`${styles.table} ${hasActions ? styles.actionTable : ''}`}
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
            return (
              <tr key={row.id}>
                <td>
                  {row.object}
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
