import type { Metadata } from 'next';
import {
  HotelDirectory,
  type HotelParams,
} from '../../components/hotel-directory';
import { site } from '../../lib/server';
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<HotelParams>;
}): Promise<Metadata> {
  const params = await searchParams;
  return {
    title: 'Отели России — адреса и контакты',
    description:
      'Гостиницы, санатории и апарт-отели. Адреса, фотографии, контакты и объявления о жилье поблизости.',
    alternates: { canonical: site + '/hotels' },
    robots: { index: !params.q && !params.page, follow: true },
  };
}
export default async function Hotels({
  searchParams,
}: {
  searchParams: Promise<HotelParams>;
}) {
  return <HotelDirectory params={await searchParams} />;
}
