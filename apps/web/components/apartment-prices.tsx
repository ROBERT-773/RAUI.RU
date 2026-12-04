'use client';
import { useEffect, useRef, useState } from 'react';
import type { ApartmentPriceEstimate } from '@raui/types/product';
import { api, money } from '../lib/client';
import { catalogHref } from '../lib/catalog-links';
import styles from './apartment-prices.module.css';

type Address = {
  formatted: string;
  locality: string;
  latitude: number;
  longitude: number;
};
export default function ApartmentPrices({
  regionCode,
}: { regionCode?: string | undefined } = {}) {
  const [address, setAddress] = useState(''),
    [selected, setSelected] = useState<Address | null>(null);
  const [rooms, setRooms] = useState(''),
    [area, setArea] = useState('');
  const [lookup, setLookup] = useState<{
    key: string;
    items: Address[];
    failed: boolean;
  } | null>(null);
  const [result, setResult] = useState<ApartmentPriceEstimate | null>(null),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const revision = useRef(0),
    first = useRef<HTMLButtonElement>(null),
    roomsField = useRef<HTMLInputElement>(null);
  const query = address.trim(),
    key = JSON.stringify([regionCode, query]);
  const matches =
    !selected && query.length >= 3 && lookup?.key === key ? lookup : null;
  const size = Number(area.replace(',', '.')),
    count = Number(rooms),
    hundredths = Math.round(size * 100);
  const addressSearch = catalogHref({
    q: query,
    category: 'apartment',
    dealType: 'sale',
    ...(regionCode && { regionCode }),
    attributes: {
      ...(rooms && Number.isInteger(count) && count >= 0 && count <= 50
        ? { rooms: { min: count, max: count } }
        : {}),
      ...(size > 0 && size <= 10000
        ? {
            area: {
              min: (hundredths * 8) / 1000,
              max: (hundredths * 12) / 1000,
            },
          }
        : {}),
    },
  });
  useEffect(
    () => () => {
      revision.current++;
    },
    [],
  );
  useEffect(() => {
    if (selected || query.length < 3) return;
    let active = true;
    const delay = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      if (regionCode) params.set('regionCode', regionCode);
      void api<Address[]>('v1/geo/catalogue-addresses?' + params).then(
        (items) => {
          if (active) setLookup({ key, items, failed: false });
        },
        () => {
          if (active) setLookup({ key, items: [], failed: true });
        },
      );
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(delay);
    };
  }, [query, selected, regionCode, key]);
  function clear() {
    revision.current++;
    setResult(null);
    setError('');
    setPending(false);
  }
  function estimate(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) {
      setError('Выберите адрес дома из подсказок.');
      return;
    }
    if (
      !rooms ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > 50 ||
      !Number.isFinite(size) ||
      size <= 0 ||
      size > 10000
    ) {
      setError('Проверьте количество комнат и общую площадь.');
      return;
    }
    const version = ++revision.current;
    setPending(true);
    setError('');
    setResult(null);
    void api<ApartmentPriceEstimate>('v1/analytics/apartment-prices', 'POST', {
      latitude: selected.latitude,
      longitude: selected.longitude,
      rooms: count,
      area: size,
    })
      .then(
        (value) => {
          if (revision.current === version) setResult(value);
        },
        () => {
          if (revision.current === version)
            setError('Не удалось рассчитать ориентир. Попробуйте ещё раз.');
        },
      )
      .finally(() => {
        if (revision.current === version) setPending(false);
      });
  }
  return (
    <div className={styles.panel}>
      <form onSubmit={estimate} className={styles.form}>
        <label htmlFor="estimate-address">Адрес дома</label>
        <input
          id="estimate-address"
          value={address}
          maxLength={150}
          required
          autoComplete="off"
          onChange={(event) => {
            clear();
            setSelected(null);
            setAddress(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && matches?.items.length) {
              event.preventDefault();
              first.current?.focus();
            }
          }}
        />
        {matches &&
          (matches.items.length ? (
            <ul className={styles.addresses} aria-label="Найденные адреса">
              {matches.items.map((item, i) => (
                <li
                  key={JSON.stringify([
                    item.formatted,
                    item.latitude,
                    item.longitude,
                  ])}
                >
                  <button
                    type="button"
                    ref={i === 0 ? first : undefined}
                    onClick={() => {
                      clear();
                      setAddress(item.formatted);
                      setSelected(item);
                      roomsField.current?.focus();
                    }}
                  >
                    {item.formatted} · {item.locality}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div>
              <p role="status">
                {matches.failed
                  ? 'Адресный справочник временно недоступен.'
                  : 'В справочнике нет такого адреса. Уточните улицу, город и номер дома.'}
              </p>
              <a href={addressSearch}>Искать объявления по введённому адресу</a>
            </div>
          ))}
        <div className={styles.row}>
          <label>
            Количество комнат
            <input
              ref={roomsField}
              aria-describedby="estimate-rooms-hint"
              type="number"
              inputMode="numeric"
              min={0}
              max={50}
              step={1}
              required
              value={rooms}
              onChange={(event) => {
                clear();
                setRooms(event.target.value);
              }}
            />
          </label>
          <label>
            Общая площадь, м²
            <input
              inputMode="decimal"
              pattern="[0-9]+([,.][0-9]{1,2})?"
              maxLength={8}
              required
              value={area}
              onChange={(event) => {
                clear();
                setArea(event.target.value);
              }}
            />
          </label>
        </div>
        <small id="estimate-rooms-hint">Для студии укажите 0 комнат.</small>
        <button type="submit" className="primary" disabled={pending}>
          {pending ? 'Идёт расчёт…' : 'Рассчитать ориентир'}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
      <div aria-live="polite" aria-atomic="true">
        {result && (
          <section className={styles.result}>
            {result.status === 'available' ? (
              <>
                <h2>Диапазон цен предложения</h2>
                <p className={styles.amount}>
                  {money(result.range.low)} — {money(result.range.high)}
                </p>
                <p>
                  Расчёт на{' '}
                  {new Intl.DateTimeFormat('ru-RU', {
                    dateStyle: 'long',
                    timeZone: 'UTC',
                  }).format(new Date(result.asOf + 'T00:00:00Z'))}
                  . В выборке не менее {result.sampleSizeFloor} сопоставимых
                  объявлений.
                </p>
              </>
            ) : (
              <p>
                <strong>
                  Недостаточно сопоставимых объявлений для расчёта.
                </strong>{' '}
                Диапазон доступен от пяти квартир у трёх продавцов.
              </p>
            )}
            <a href={catalogHref(result.search)}>
              Посмотреть похожие объявления
            </a>
          </section>
        )}
      </div>
      <details className={styles.criteria}>
        <summary>Как рассчитывается ориентир</summary>
        <p>
          Учитываем опубликованные за последние 30 дней квартиры в продаже в
          пределах 2 км от выбранного дома, с тем же числом комнат и площадью в
          пределах ±20% от указанной.
        </p>
        <p>
          Объявления об одном объекте и подтверждённые дубли учитываем один раз.
          Нижняя и верхняя границы соответствуют 25-му и 75-му процентилям цены
          предложения за м², умноженным на вашу площадь. Итоговая цена сделки
          может отличаться.
        </p>
      </details>
    </div>
  );
}
