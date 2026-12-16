import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Breadcrumbs from '../../../components/breadcrumbs';
import { publicPageMeta } from '../../../components/public-page-meta';
import { HotelPhoto } from '../../../components/hotel-directory';
import ListingLocationMap from '../../../components/listing-location-map';
import {
  findHotel,
  hotelDataDate,
  hotelSearchBounds,
  phoneText,
  type Hotel,
} from '../../../lib/hotels';
import { catalogHref } from '../../../lib/catalog-links';
import { jsonLd } from '../../../lib/security';
import { site } from '../../../lib/server';
import styles from '../hotels.module.css';

type Props = { params: Promise<{ hotel: string }> };

function hotelDescription(hotel: Hotel) {
  const address = hotel.address.replace(/\.+$/, '');
  let details: string;
  if (
    hotel.slug ===
      'azimut-saint-petersburg-a-hotel-fontanka-saint-petersburg' &&
    hotel.point
  ) {
    details = 'Посмотрите отель на карте и найдите посуточные квартиры рядом.';
  } else if (
    hotel.slug === 'azimut-saint-petersburg-azimut-hotel-saint-petersburg' &&
    hotel.register &&
    new URL(hotel.register).hostname === 'tourism.fsa.gov.ru'
  ) {
    details = 'Телефон, официальный сайт и запись в реестре Росаккредитации.';
  } else {
    return address + '. Телефон, расположение и жильё поблизости.';
  }

  const prefix = hotel.city + ', ';
  const location =
    hotel.name.endsWith(hotel.city) && address.startsWith(prefix)
      ? address.slice(prefix.length)
      : address;
  return `${hotel.name} — ${location}. ${details}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const hotel = findHotel((await params).hotel);
  if (!hotel) notFound();
  const meta = publicPageMeta({
    title: hotel.name + ' — ' + hotel.city,
    description: hotelDescription(hotel),
    url: site + hotel.path,
  });
  if (!hotel.photo) return meta;
  return {
    ...meta,
    openGraph: {
      ...meta.openGraph,
      images: [{ url: site + hotel.photo.file, alt: hotel.name }],
    },
  };
}
export default async function HotelPage({ params }: Props) {
  const h = findHotel((await params).hotel);
  if (!h) notFound();
  const date = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(hotelDataDate));
  const point = h.point;
  const bounds = point ? hotelSearchBounds(point) : undefined;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name: h.name,
    url: site + h.path,
    sameAs: h.website,
    telephone: h.phone,
    address: {
      '@type': 'PostalAddress',
      addressLocality: h.city,
      streetAddress: h.address,
    },
    ...(point
      ? {
          geo: {
            '@type': 'GeoCoordinates',
            latitude: point[0],
            longitude: point[1],
          },
        }
      : {}),
    ...(h.photo ? { image: site + h.photo.file } : {}),
  };
  const localSearch = bounds ? { bounds } : { locality: h.city };
  const mapQuery = new URLSearchParams({
    text: 'Кафе рядом с ' + h.address,
    ...(point ? { ll: point[1] + ',' + point[0], z: '16' } : {}),
  });
  return (
    <main id="content" className={styles.directory}>
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Отели России', href: '/hotels' },
          { label: h.city, href: '/hotels/cities/' + h.citySlug },
          { label: h.name, href: h.path },
        ]}
      />
      <article>
        <h1>{h.name}</h1>
        <div className={h.photo ? styles.split : styles.contactOnly}>
          {h.photo && <HotelPhoto hotel={h} hero />}
          <section className={styles.contact}>
            <h2>Адрес и контакты</h2>
            <p>{h.address}</p>
            <a className={styles.primary} href={'tel:' + h.phone}>
              {phoneText(h.phone)}
            </a>
            <a href={h.website}>Официальный сайт отеля</a>
            {h.gallery && h.gallery !== h.website && (
              <a href={h.gallery}>Фотографии на сайте отеля</a>
            )}
            {h.register && (
              <a href={h.register}>
                {new URL(h.register).hostname === 'tourism.fsa.gov.ru'
                  ? 'Запись в Росаккредитации'
                  : 'Выписка на сайте отеля (PDF)'}
              </a>
            )}
            <p className={styles.meta}>
              {h.source === h.website ? (
                'Сведения проверены'
              ) : (
                <>
                  Сведения с <a href={h.source}>сайта оператора</a> проверены
                </>
              )}{' '}
              <time dateTime={hotelDataDate}>{date}</time>
            </p>
          </section>
        </div>
        <section className={styles.neighbourhood}>
          <h2>{point ? 'Рядом с отелем' : 'Жильё в этом направлении'}</h2>
          <div className={styles.areaLinks}>
            <Link
              href={catalogHref({
                ...localSearch,
                dealType: 'short_rent',
                category: 'apartment',
              })}
            >
              {point ? 'Посуточные квартиры рядом' : 'Снять посуточно'}
            </Link>
            <Link href={catalogHref({ ...localSearch, dealType: 'long_rent' })}>
              Снять надолго
            </Link>
            <Link href={catalogHref({ ...localSearch, dealType: 'sale' })}>
              Купить жильё
            </Link>
            <a href={'https://yandex.ru/maps/?' + mapQuery}>
              Кафе на Яндекс Картах
            </a>
          </div>
          {point && (
            <ListingLocationMap
              revealOnOpen
              latitude={point[0]}
              longitude={point[1]}
            />
          )}
        </section>
      </article>
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: jsonLd(schema) }}
      />
    </main>
  );
}
