import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../../components/public-page-meta';
import {
  HotelDirectory,
  type HotelParams,
} from '../../../../components/hotel-directory';
import { findHotelCity } from '../../../../lib/hotels';
import { site } from '../../../../lib/server';
type Props = {
  params: Promise<{ city: string }>;
  searchParams: Promise<HotelParams>;
};

function cityInfo({ name, slug }: { name: string; slug: string }) {
  return {
    title: name + ' — гостиницы и отели',
    description:
      name +
      ' — отели, их адреса и контакты. Найдите отель по названию или адресу и посмотрите жильё поблизости.',
    url: site + '/hotels/cities/' + slug,
  };
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const city = findHotelCity((await params).city);
  if (!city) notFound();
  const query = await searchParams;
  return {
    ...publicPageMeta(cityInfo(city)),
    robots: { index: !query.q && !query.page, follow: true },
  };
}
export default async function City({ params, searchParams }: Props) {
  const city = findHotelCity((await params).city);
  if (!city) notFound();
  return (
    <>
      <PublicPageMarkup
        info={cityInfo(city)}
        nonce={(await headers()).get('x-nonce')}
      />
      <HotelDirectory params={await searchParams} city={city} />
    </>
  );
}
