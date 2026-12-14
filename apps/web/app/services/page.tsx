import Link from 'next/link';
import type { Metadata } from 'next';
import { PageBreadcrumbs } from '../../components/breadcrumbs';
import { site } from '../../lib/server';
import styles from './services.module.css';

export const metadata: Metadata = {
  title: 'Сервисы — RAUI.RU',
  alternates: { canonical: site + '/services' },
};

export default function Services() {
  return (
    <main id="content" className={styles.page}>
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
          <h2>Поиск и избранное</h2>
          <p>Подбирайте объекты на карте и сохраняйте подходящие варианты.</p>
          <div className={styles.links}>
            <Link href="/search?mode=map">Карта недвижимости</Link>
            <Link href="/services/apartment-prices">
              Узнать ориентир цены квартиры
            </Link>
            <Link href="/account">Личный кабинет</Link>
          </div>
        </section>
        <section className={styles.card}>
          <h2>
            <Link href="/hotels">Отели России</Link>
          </h2>
          <p>Адреса и контакты гостиниц, фотографии и жильё поблизости.</p>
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
