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
    feedback = useRef<HTMLDivElement>(null),
    first = useRef<HTMLButtonElement>(null),
    roomsField = useRef<HTMLInputElement>(null);
  const query = address.trim(),
    key = JSON.stringify([regionCode, query]);
  const matches =
    !selected && query.length >= 3 && lookup?.key === key ? lookup : null;
  const size = Number(area.replace(',', '.')),
    count = Number(rooms),
    hundredths = Math.round(size * 100);
  const areaValid =
    /^[0-9]+([,.][0-9]{1,2})?$/.test(area) && size > 0 && size <= 10000;
  const roomsValid = /^\d+$/.test(rooms) && count <= 50;
  const addressSearch = catalogHref({
    q: query,
    category: 'apartment',
    dealType: 'sale',
    ...(regionCode && { regionCode }),
    attributes: {
      ...(roomsValid ? { rooms: { min: count, max: count } } : {}),
      ...(areaValid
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
  useEffect(() => {
    if (!result && !error) return;
    const node = feedback.current;
    if (!node) return;
    node.scrollIntoView?.({ block: 'nearest' });
  }, [result, error]);
  function estimate(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!selected) {
      setError('Выберите адрес дома из подсказок.');
      return;
    }
    if (!roomsValid) {
      setError('Укажите целое число комнат от 0 до 50. Для студии введите 0.');
      return;
    }
    if (!areaValid) {
      setError(
        'Укажите площадь от 0,01 до 10\u00a0000\u00a0м². Допустимо до двух знаков после запятой.',
      );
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
      <form onSubmit={estimate} className={styles.form} noValidate>
        <label htmlFor="estimate-address">Адрес дома</label>
        <input
          id="estimate-address"
          placeholder="Город, улица, дом"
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
        {!selected && query.length >= 3 && !matches && (
          <span role="status">Ищем адрес…</span>
        )}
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
          <div>
            <div className={styles.roomsLabel}>
              <label htmlFor="estimate-rooms">Количество комнат</label>
              <small id="estimate-rooms-hint">Студия — 0</small>
            </div>
            <input
              id="estimate-rooms"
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
          </div>
          <div>
            <label htmlFor="estimate-area">Общая площадь, м²</label>
            <input
              id="estimate-area"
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
          </div>
        </div>
        <button type="submit" className="primary" aria-disabled={pending}>
          {pending ? 'Идёт расчёт…' : 'Рассчитать ориентир'}
        </button>
      </form>
      <div
        className={styles.feedback}
        ref={feedback}
        aria-live="polite"
        aria-atomic="true"
      >
        {error && <p role="alert">{error}</p>}
        {result && (
          <section className={styles.result}>
            {result.status === 'available' ? (
              <>
                <h2>Диапазон цен предложения</h2>
                <p className={styles.amount}>
                  <span>от&nbsp;{money(result.range.low)}</span>{' '}
                  <span>до&nbsp;{money(result.range.high)}</span>
                </p>
                <p>
                  Расчёт на{' '}
                  {new Intl.DateTimeFormat('ru-RU', {
                    dateStyle: 'long',
                    timeZone: 'UTC',
                  })
                    .format(new Date(result.asOf + 'T00:00:00Z'))
                    .replace(/\.$/, '')}
                  . В выборке не менее {result.sampleSizeFloor} сопоставимых
                  объявлений.
                </p>
              </>
            ) : (
              <p>
                <strong>
                  Недостаточно сопоставимых объявлений для расчёта.
                </strong>{' '}
                Для расчёта нужны хотя бы пять квартир от трёх разных продавцов.
              </p>
            )}
            <a href={catalogHref(result.search)}>
              Посмотреть похожие объявления
            </a>
          </section>
        )}
      </div>
      <aside className={styles.criteria} aria-labelledby="estimate-criteria">
        <h2 id="estimate-criteria">Какие квартиры сравниваем</h2>
        <ul>
          <li>
            В радиусе <strong>2&nbsp;км</strong> от дома
          </li>
          <li>
            С тем же числом комнат и разницей в площади до <strong>20%</strong>
          </li>
          <li>
            Из объявлений о продаже за последние <strong>30&nbsp;дней</strong>
          </li>
        </ul>
        <details>
          <summary>Как рассчитывается ориентир</summary>
          <p>
            Объявления об одном объекте и подтверждённые дубли учитываем один
            раз. Нижняя и верхняя границы соответствуют 25-му и 75-му
            процентилям цены предложения за м², умноженным на вашу площадь.
            Итоговая цена сделки может отличаться.
          </p>
        </details>
      </aside>
    </div>
  );
}
