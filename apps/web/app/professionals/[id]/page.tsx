import type { Metadata } from 'next';
import Image from 'next/image';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Card } from '../../../components/card';
import { publicProfessional, publicRegions, site } from '../../../lib/server';
import { jsonLd } from '../../../lib/security';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ region?: string; page?: string }>;
};

const labels = {
  agent: 'Агент по недвижимости',
  agency: 'Агентство недвижимости',
};

async function loadProfile({ params, searchParams }: Props) {
  const [{ id }, { region, page }, regions] = await Promise.all([
    params,
    searchParams,
    publicRegions(),
  ]);
  const selected = regions.find(({ code }) => code === region);
  const pageNumber =
    typeof page === 'string' && /^[1-9][0-9]{0,8}$/.test(page)
      ? Number(page)
      : 1;
  const profile = await publicProfessional(id, selected?.code, pageNumber);
  if (!profile) notFound();
  return { id, regions, selected, pageNumber, profile };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { profile } = await loadProfile(props);
  const title = profile.name + ' — ' + labels[profile.kind] + ' | RAUI.RU';
  const description = 'Публичный профиль и регионы работы — ' + profile.name;
  const url = site + '/professionals/' + profile.id;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url },
  };
}

export default async function Page(props: Props) {
  const { id, regions, selected, pageNumber, profile } =
    await loadProfile(props);
  function pageHref(number: number) {
    const query = new URLSearchParams();
    if (selected) query.set('region', selected.code);
    if (number > 1) query.set('page', String(number));
    return '/professionals/' + id + (query.size ? '?' + query : '');
  }
  if (pageNumber > Math.max(1, profile.listingPageCount))
    redirect(pageHref(Math.max(1, profile.listingPageCount)));
  const workRegions = regions.filter(({ code }) =>
    profile.regionCodes.includes(code),
  );

  const structured = {
    '@context': 'https://schema.org',
    '@type': profile.kind === 'agent' ? 'Person' : 'RealEstateAgent',
    name: profile.name,
    url: site + '/professionals/' + profile.id,
    image: site + profile.avatarUrl,
  };
  return (
    <main id="content">
      <Link
        href={{
          pathname: '/professionals',
          query: {
            kind: profile.kind,
            ...(selected ? { region: selected.code } : {}),
          },
        }}
      >
        Агенты и агентства
      </Link>
      <article
        className="panel"
        style={{
          maxWidth: '42rem',
          marginInline: 'auto',
          overflowWrap: 'anywhere',
        }}
      >
        <Image
          src={profile.avatarUrl}
          unoptimized
          width={96}
          height={96}
          alt=""
        />
        <p>{labels[profile.kind]}</p>
        <h1>{profile.name}</h1>
        <h2>Регионы работы</h2>
        <ul>
          {workRegions.map(({ code, name }) => (
            <li key={code}>{name}</li>
          ))}
        </ul>
        <Link href="/search">Перейти к поиску недвижимости</Link>
      </article>
      <section aria-labelledby="professional-listings">
        <h2 id="professional-listings">Опубликованные объявления</h2>
        {workRegions.length > 0 && (
          <nav className="toolbar" aria-label="Фильтр объявлений по региону">
            <Link
              href={'/professionals/' + id}
              aria-current={!selected ? 'page' : undefined}
            >
              Все регионы ({profile.listingCount.toLocaleString('ru-RU')})
            </Link>
            {workRegions.map(({ code, name }) => (
              <Link
                key={code}
                href={{
                  pathname: '/professionals/' + id,
                  query: { region: code },
                }}
                aria-current={selected?.code === code ? 'page' : undefined}
              >
                {name} (
                {(profile.listingCountsByRegion[code] ?? 0).toLocaleString(
                  'ru-RU',
                )}
                )
              </Link>
            ))}
          </nav>
        )}
        {profile.listings.length > 0 ? (
          <div className="cards">
            {profile.listings.map((listing) => (
              <Card key={listing.id} listing={listing} />
            ))}
          </div>
        ) : (
          <p>
            {selected
              ? 'В этом регионе пока нет опубликованных объявлений.'
              : 'У этого профиля пока нет опубликованных объявлений.'}
          </p>
        )}
        {profile.listingPageCount > 1 && (
          <nav className="toolbar" aria-label="Страницы объявлений">
            {pageNumber > 1 && (
              <Link href={pageHref(pageNumber - 1)}>Предыдущая</Link>
            )}
            <span>
              Страница {pageNumber} из {profile.listingPageCount}
            </span>
            {pageNumber < profile.listingPageCount && (
              <Link href={pageHref(pageNumber + 1)}>Следующая</Link>
            )}
          </nav>
        )}
      </section>
      <script
        type="application/ld+json"
        nonce={(await headers()).get('x-nonce') ?? undefined}
        dangerouslySetInnerHTML={{ __html: jsonLd(structured) }}
      />
    </main>
  );
}
