import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import { PageBreadcrumbs } from '../../../components/breadcrumbs';
import Link from 'next/link';
import {
  formatBonusCredits,
  offerDescription,
  offerName,
} from '../../../lib/promotion-tariffs';
import { publicPromotionTariffs, site } from '../../../lib/server';
import styles from '../support.module.css';

const info = {
  url: site + '/support/promotion',
  title: 'Тарифы и продвижение объявлений — RAUI.RU',
  description:
    'Что дают поднятие, выделение и витрина и когда списываются бонусы.',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function PromotionTariffsPage() {
  const tariffs = await publicPromotionTariffs();
  const offers = tariffs?.offers ?? [];
  return (
    <main id="content" className={styles.page}>
      <PublicPageMarkup
        info={info}
        type="WebPage"
        nonce={(await headers()).get('x-nonce')}
      />
      <PageBreadcrumbs
        title="Тарифы и продвижение"
        parents={[{ label: 'Служба поддержки', href: '/support' }]}
      />
      <h1>Тарифы и продвижение</h1>
      <p>
        Обычная публикация бесплатна. Бонусы нужны только для выбранных услуг
        продвижения.
      </p>
      {tariffs?.starterBalance && (
        <p>
          Подтверждённым кабинетам размещения разово начисляется{' '}
          {formatBonusCredits(tariffs.starterBalance)}.
        </p>
      )}
      <section className={styles.questions} aria-labelledby="promotion-tariffs">
        <h2 id="promotion-tariffs">Услуги продвижения</h2>
        {offers.length ? (
          <dl className={styles.tariffs}>
            {offers.map((offer) => (
              <div key={offer.kind}>
                <dt>
                  <strong>{offerName(offer.kind)}</strong> ·{' '}
                  {formatBonusCredits(offer.cost)}
                </dt>
                <dd>{offerDescription(offer)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>
            Тарифы временно недоступны. Цену можно проверить перед
            подтверждением в кабинете.
          </p>
        )}
      </section>
      <h2>Как запустить продвижение</h2>
      <ol>
        <li>
          Откройте «Мои объявления» и выберите «Продвинуть» рядом с
          опубликованным объектом.
        </li>
        <li>
          Выберите услугу. Проверьте стоимость, срок и остаток бонусов после
          списания.
        </li>
        <li>
          Подтвердите запуск. У объекта появится статус действующей услуги.
          Когда можно повторить поднятие, указано в окне продвижения.
        </li>
      </ol>
      <div className={styles.questions}>
        <h2>Частые вопросы</h2>
        <details>
          <summary>Зачем продлевать публикацию?</summary>
          <p>
            Продление сохраняет объявление в каталоге, когда заканчивается его
            срок. Поднятие меняет видимость в сортировке «Сначала новые», а
            выделение меняет оформление. Срок публикации от продвижения не
            увеличивается.
          </p>
        </details>
        <details>
          <summary>Когда списываются бонусы?</summary>
          <p>
            При успешном подтверждении запуска. Если объект недоступен, бонусов
            недостаточно или витрина заполнена, баланс сохраняется.
          </p>
        </details>
        <details>
          <summary>Где посмотреть бонусы и срок услуги?</summary>
          <p>
            Баланс показан над списком «Мои объявления». Статус продвижения
            указан у нужного объекта. Если в вашем кабинете есть рублёвый
            кошелёк, бонусы показаны отдельным балансом.
          </p>
        </details>
        <details>
          <summary>Что происходит, если снять объявление?</summary>
          <p>
            Оно перестаёт показываться в поиске и на витрине. Когда объявление
            снова опубликовано, можно выбрать новую услугу. Следующее поднятие
            доступно через сутки после предыдущего.
          </p>
        </details>
      </div>
      <p>
        <Link href="/account/listings" prefetch={false}>
          Перейти в «Мои объявления»
        </Link>
      </p>
    </main>
  );
}
