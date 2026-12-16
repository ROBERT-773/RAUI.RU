import Link from 'next/link';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import type { Metadata } from 'next';
import { PageBreadcrumbs } from '../../components/breadcrumbs';
import { site } from '../../lib/server';
import styles from './services.module.css';

const info = {
  title: 'Сервисы для поиска недвижимости и сделок — РАУИ',
  description:
    'Найдите недвижимость на карте, сравните цены на квартиры и скачайте документы для сделки. Здесь же можно выбрать отель или открыть свои объявления.',
  url: site + '/services',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function Services() {
  const nonce = (await headers()).get('x-nonce');
  return (
    <main id="content" className={styles.page}>
      <PublicPageMarkup info={info} nonce={nonce} />
      <PageBreadcrumbs title="Сервисы" />
      <h1>Сервисы</h1>
      <div className={styles.services}>
        <section className={styles.card} id="deals">
          <h2>Сделки и объявления</h2>
          <p>
            Проверьте документы на квартиру, подготовьтесь к покупке или найму и
            скачайте бланки для передачи ключей.
          </p>
          <div className={styles.links}>
            <Link href="/articles/sdelka">Документы для сделки</Link>
            <Link href="/account/listings">Мои объявления</Link>
          </div>
        </section>
        <section className={styles.card}>
          <h2>Поиск и цены</h2>
          <p>
            Найдите объекты на карте и сравните цены на похожие квартиры
            поблизости.
          </p>
          <div className={styles.links}>
            <Link href="/search?mode=map">Карта недвижимости</Link>
            <Link href="/services/apartment-prices">
              Узнать ориентир цены квартиры
            </Link>
            <Link href="/account">Личный кабинет</Link>
          </div>
        </section>
        <section className={styles.card}>
          <h2>Отели России</h2>
          <p>Адреса и контакты гостиниц, фотографии и жильё поблизости.</p>
          <Link href="/hotels">Посмотреть отели</Link>
        </section>
        <section className={styles.card} id="mobile">
          <h2>Мобильная версия</h2>
          <p>
            Откройте веб-версию в мобильном браузере. Для быстрого доступа
            добавьте страницу на главный экран через меню браузера.
          </p>
          <Link href="/">На главную</Link>
        </section>
      </div>
    </main>
  );
}
