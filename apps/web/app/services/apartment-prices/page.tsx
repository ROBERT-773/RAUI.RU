import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import { PageBreadcrumbs } from '../../../components/breadcrumbs';
import ApartmentPrices from '../../../components/apartment-prices';
import { catalogRegionByCode } from '../../../lib/region-catalog';
import { site } from '../../../lib/server';

const info = {
  title: 'Узнать ориентир цены квартиры — РАУИ',
  description:
    'Укажите адрес, количество комнат и площадь. РАУИ покажет диапазон цен по объявлениям о продаже похожих квартир в радиусе 2 км.',
  url: site + '/services/apartment-prices',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function ApartmentPricePage({
  searchParams,
}: {
  searchParams: Promise<{ regionCode?: string | string[] }>;
}) {
  const { regionCode } = await searchParams;
  const region =
    typeof regionCode === 'string'
      ? catalogRegionByCode(regionCode)
      : undefined;
  return (
    <main id="content">
      <PublicPageMarkup
        info={info}
        type="WebPage"
        nonce={(await headers()).get('x-nonce')}
      />
      <PageBreadcrumbs
        title="Оценка квартиры"
        parents={[{ label: 'Сервисы', href: '/services' }]}
      />
      <h1>Узнать ориентир цены</h1>
      <p>
        Выберите дом{region ? ' в регионе «' + region.name + '»' : ''} из
        подсказок, чтобы сравнить цены на похожие квартиры.
      </p>
      <ApartmentPrices regionCode={region?.code} />
    </main>
  );
}
