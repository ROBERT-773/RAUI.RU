import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import { PageBreadcrumbs } from '../../../components/breadcrumbs';
import { site } from '../../../lib/server';
import Link from 'next/link';
import listingRules from '@raui/config/registration-listing-rules.json';
import styles from '../support.module.css';

const info = {
  url: site + '/support/placement-rules',
  title: 'Правила размещения объявлений — RAUI.RU',
  description:
    'Что проверить в объявлении перед отправкой на модерацию и куда обратиться после проверки.',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function PlacementRulesPage() {
  return (
    <main id="content" className={styles.page}>
      <PublicPageMarkup
        info={info}
        type="WebPage"
        nonce={(await headers()).get('x-nonce')}
      />
      <PageBreadcrumbs
        title="Правила размещения объявлений"
        parents={[{ label: 'Служба поддержки', href: '/support' }]}
      />
      <h1>Правила размещения объявлений</h1>
      <p>
        Редакция от{' '}
        <time dateTime={listingRules.version}>
          {listingRules.version.split('-').reverse().join('.')}
        </time>
        .
      </p>
      <h2>Перед отправкой на модерацию</h2>
      <ul>
        <li>
          Убедитесь, что объект ещё продаётся или сдаётся. Если вы представляете
          собственника, проверьте, что он поручил вам размещение, и укажите свою
          роль.
        </li>
        <li>
          Сверьте адрес и точку на карте, площадь, цену и условия сделки. При
          аренде укажите период оплаты, залог, комиссию и обязательные платежи,
          если они есть.
        </li>
        <li>
          Покажите именно этот объект. Используйте фотографии, планировки и
          текст, которые вы вправе публиковать. Проверьте, что на снимках не
          видны чужие телефоны, паспорта или договоры.
        </li>
        <li>
          Откройте предпросмотр и проверьте номер для связи. Когда объект продан
          или сдан, снимите объявление с публикации.
        </li>
      </ul>
      <h2>Если модератор отклонил объявление</h2>
      <p>
        Откройте причину отклонения в разделе{' '}
        <Link href="/account/listings">«Мои объявления»</Link>. Исправьте
        указанные сведения, сохраните изменения и снова проверьте предпросмотр.
      </p>
      <p>
        Если решение кажется ошибочным,{' '}
        <Link href="/support?write=1&topic=moderation">
          запросите пересмотр
        </Link>
        . Укажите ссылку или номер объявления и поясните, с чем вы не согласны.
      </p>
      <h2>Если вы заметили нарушение</h2>
      <p>
        <Link href="/support?write=1&topic=complaint">
          Пожаловаться на объявление
        </Link>{' '}
        можно после входа в аккаунт. Укажите объявление и что именно нужно
        проверить, например чужую фотографию или неверную цену.
      </p>
    </main>
  );
}
