import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../components/public-page-meta';
import {
  HotelDirectory,
  type HotelParams,
} from '../../components/hotel-directory';
import { site } from '../../lib/server';

const info = {
  title: 'Отели России — адреса и контакты',
  description:
    'Найдите гостиницу, санаторий или апарт-отель по городу, названию или адресу. Посмотрите фотографии, контакты и объявления о жилье поблизости.',
  url: site + '/hotels',
};

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<HotelParams>;
}): Promise<Metadata> {
  const params = await searchParams;
  return {
    ...publicPageMeta(info),
    robots: { index: !params.q && !params.page, follow: true },
  };
}
export default async function Hotels({
  searchParams,
}: {
  searchParams: Promise<HotelParams>;
}) {
  return (
    <>
      <PublicPageMarkup info={info} nonce={(await headers()).get('x-nonce')} />
      <HotelDirectory params={await searchParams} />
    </>
  );
}
