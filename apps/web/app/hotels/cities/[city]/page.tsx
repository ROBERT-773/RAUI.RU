import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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
export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const city = findHotelCity((await params).city);
  if (!city) notFound();
  const query = await searchParams;
  return {
    title: city.name + ' — гостиницы и отели',
    description:
      'Где остановиться по направлению ' +
      city.name +
      '. Адреса, контакты и жильё рядом.',
    alternates: { canonical: site + '/hotels/cities/' + city.slug },
    robots: { index: !query.q && !query.page, follow: true },
  };
}
export default async function City({ params, searchParams }: Props) {
  const city = findHotelCity((await params).city);
  if (!city) notFound();
  return <HotelDirectory params={await searchParams} city={city} />;
}
