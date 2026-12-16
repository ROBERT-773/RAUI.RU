import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import { PageBreadcrumbs } from '../../../components/breadcrumbs';
import { site } from '../../../lib/server';
import Link from 'next/link';
import styles from '../support.module.css';

const info = {
  url: site + '/support/xml',
  title: 'Как подключить фид объявлений — РАУИ',
  description:
    'Где взять ссылку на XML-фид и как проверить объявления в кабинете РАУИ.',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function FeedGuide() {
  return (
    <main id="content" className={styles.page}>
      <PublicPageMarkup
        info={info}
        type="WebPage"
        nonce={(await headers()).get('x-nonce')}
      />
      <PageBreadcrumbs
        title="Как подключить фид объявлений"
        parents={[{ label: 'Служба поддержки', href: '/support' }]}
      />
      <Link href="/account/listings?tab=feed">Назад к фидам</Link>
      <h1>Как подключить фид объявлений</h1>
      <h2>Где взять ссылку</h2>
      <p>
        Откройте в своей CRM раздел выгрузки объявлений. Выберите формат Яндекс
        Недвижимости, Авито, ЦИАН или Домклика и скопируйте постоянную
        HTTPS-ссылку на XML-файл. По этому адресу должен открываться сам файл.
        Если доступ к настройкам есть только у администратора вашей CRM,
        запросите ссылку у него.
      </p>
      <h2>Как добавить фид</h2>
      <ol>
        <li>
          В разделе «Мои объявления» откройте вкладку «Фид» и нажмите «Добавить
          фид».
        </li>
        <li>
          Укажите компанию, от имени которой размещаете объекты, и выберите
          формат из настроек CRM. Вставьте ссылку. Фиду можно дать название,
          например по адресу офиса.
        </li>
        <li>
          Нажмите «Отправить на проверку». Если кабинет пока позволяет только
          сохранить черновик, вернитесь к нему после настройки доступа.
        </li>
      </ol>
      <h2>Если домен источника ещё не подключён</h2>
      <p>
        Отправьте в поддержку название домена вашей CRM. Полную ссылку с ключом
        доступа вводите только в поле фида своего кабинета. После подключения
        домена повторите проверку.
      </p>
      <h2>Где посмотреть результат</h2>
      <p>
        В отчёте проверки видны количество проверенных объектов и ошибки.
        Раскройте «Посмотреть ошибки», исправьте данные в CRM и запустите
        проверку снова. Автоматическая публикация включается отдельно для
        одобренного источника.
      </p>
      <p>
        <Link href="/account/listings?tab=feed">Открыть вкладку «Фид»</Link>
        {' · '}
        <Link href="/support?write=1&topic=xml">Помощь с XML-выгрузкой</Link>
      </p>
    </main>
  );
}
