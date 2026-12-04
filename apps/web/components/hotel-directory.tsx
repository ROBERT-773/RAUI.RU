import Link from 'next/link';
import Image from 'next/image';
import Breadcrumbs from './breadcrumbs';
import { hotelCities, searchHotels, type Hotel } from '../lib/hotels';
import styles from '../app/hotels/hotels.module.css';

export type HotelParams = { q?: string | string[]; page?: string | string[] };
const pageSize = 12;
export function HotelPhoto({
  hotel,
  hero = false,
}: {
  hotel: Hotel;
  hero?: boolean;
}) {
  const photo = hotel.photo;
  if (!photo) return null;
  return (
    <figure className={hero ? styles.heroPhoto : styles.cardPhoto}>
      <Image
        src={photo.file}
        width={photo.width}
        height={photo.height}
        alt={hotel.name}
        sizes={
          hero
            ? '(max-width: 700px) 100vw, 60vw'
            : '(max-width: 640px) 100vw, 32vw'
        }
        unoptimized
      />
      <figcaption>
        <a href={photo.source}>{photo.author}</a> ·{' '}
        <a href={photo.licenseUrl}>{photo.license}</a>
        {hero && ' · Уменьшенная копия в WebP'}
      </figcaption>
    </figure>
  );
}

export function HotelDirectory({
  params,
  city,
}: {
  params: HotelParams;
  city?: { slug: string; name: string };
}) {
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 160) : '';
  const results = searchHotels(q, city?.slug);
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const pageParam =
    typeof params.page === 'string' && /^\d{1,6}$/.test(params.page)
      ? Number(params.page)
      : 1;
  const page = Math.min(pageCount, Math.max(1, pageParam));
  const path = city ? '/hotels/cities/' + city.slug : '/hotels';
  function pageUrl(n: number) {
    const v = new URLSearchParams();
    if (q) v.set('q', q);
    if (n > 1) v.set('page', String(n));
    return path + (v.size ? '?' + v : '');
  }
  const crumbs = [
    { label: 'Главная', href: '/' },
    { label: 'Отели России', href: '/hotels' },
  ];
  if (city) crumbs.push({ label: city.name, href: path });
  return (
    <main id="content" className={styles.directory}>
      <Breadcrumbs items={crumbs} />
      <h1>{city ? 'Где остановиться · ' + city.name : 'Отели России'}</h1>
      <form
        action={path}
        method="get"
        role="search"
        aria-label="Поиск отелей"
        className={styles.search}
      >
        <label htmlFor="hotel-query">Город, отель или адрес</label>
        <div>
          <input
            id="hotel-query"
            name="q"
            type="search"
            maxLength={160}
            defaultValue={q}
            placeholder="Например, Казань или Невский проспект"
          />
          <button type="submit">Найти</button>
        </div>
      </form>
      {city ? (
        <Link href="/hotels">Все направления</Link>
      ) : (
        <details className={styles.destinations}>
          <summary>Выбрать город или направление</summary>
          <ul>
            {hotelCities.map((c) => (
              <li key={c.slug}>
                <Link href={'/hotels/cities/' + c.slug} prefetch={false}>
                  {c.name}
                </Link>{' '}
                <small>{c.count}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {results.length ? (
        <>
          <p className={styles.total}>
            Найдено объектов · {results.length}
            {q && (
              <>
                {' '}
                · <Link href={path}>Сбросить поиск</Link>
              </>
            )}
          </p>
          <ul className={styles.results}>
            {results.slice((page - 1) * pageSize, page * pageSize).map((h) => (
              <li key={h.slug} className={styles.card}>
                {h.photo && <HotelPhoto hotel={h} />}
                <div className={styles.cardBody}>
                  <span className={styles.locality}>{h.city}</span>
                  <h2>
                    <Link href={h.path} prefetch={false}>
                      {h.name}
                    </Link>
                  </h2>
                  <p>{h.address}</p>
                </div>
              </li>
            ))}
          </ul>
          {pageCount > 1 && (
            <nav aria-label="Страницы каталога" className={styles.pagination}>
              {page > 1 && (
                <Link href={pageUrl(page - 1)} rel="prev">
                  Назад
                </Link>
              )}
              <span>
                Страница {page} из {pageCount}
              </span>
              {page < pageCount && (
                <Link href={pageUrl(page + 1)} rel="next">
                  Далее
                </Link>
              )}
            </nav>
          )}
        </>
      ) : (
        <section className={styles.empty}>
          <h2>По запросу ничего не найдено</h2>
          <p>Попробуйте название города, улицу или часть названия отеля.</p>
          <Link href={path}>Сбросить поиск</Link>
        </section>
      )}
    </main>
  );
}
