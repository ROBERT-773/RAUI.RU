import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { publicProfessional, publicRegions, site } from '../../../lib/server';
import { jsonLd } from '../../../lib/security';

type Props = { params: Promise<{ id: string }> };

const labels = {
  agent: 'Агент по недвижимости',
  agency: 'Агентство недвижимости',
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const profile = await publicProfessional((await params).id);
  if (!profile) notFound();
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

export default async function Page({ params }: Props) {
  const profile = await publicProfessional((await params).id);
  if (!profile) notFound();
  const regions = (await publicRegions()).filter(({ code }) =>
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
          {regions.map(({ code, name }) => (
            <li key={code}>{name}</li>
          ))}
        </ul>
        <Link href="/search">Перейти к поиску недвижимости</Link>
      </article>
      <script
        type="application/ld+json"
        nonce={(await headers()).get('x-nonce') ?? undefined}
        dangerouslySetInnerHTML={{ __html: jsonLd(structured) }}
      />
    </main>
  );
}
