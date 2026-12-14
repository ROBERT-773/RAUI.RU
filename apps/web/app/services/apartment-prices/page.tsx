import type { Metadata } from 'next';
import { PageBreadcrumbs } from '../../../components/breadcrumbs';
import ApartmentPrices from '../../../components/apartment-prices';
import { catalogRegionByCode } from '../../../lib/region-catalog';
import { site } from '../../../lib/server';

export const metadata: Metadata = {
  title: 'Узнать ориентир цены квартиры — RAUI.RU',
  description:
    'Диапазон цен предложения сопоставимых квартир рядом с вашим домом.',
  alternates: { canonical: site + '/services/apartment-prices' },
};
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
      <PageBreadcrumbs
        title="Оценка квартиры"
        parents={[{ label: 'Сервисы', href: '/services' }]}
      />
      <h1>Узнать ориентир цены</h1>
      <p>
        Выберите дом{region ? ' в регионе «' + region.name + '»' : ''}, укажите
        число комнат и площадь квартиры.
      </p>
      <ApartmentPrices regionCode={region?.code} />
    </main>
  );
}
