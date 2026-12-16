import type { Metadata } from 'next';
import { jsonLd } from '../lib/security';
import { site } from '../lib/server';

type PageInfo = {
  title: string;
  description: string;
  url: string;
};

export function portalPreviewImage() {
  return { url: site + '/raui-logo-sapphire.png', alt: 'РАУИ' };
}

export function publicPageMeta(
  { title, description, url }: PageInfo,
  type: 'website' | 'article' = 'website',
) {
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type,
      title,
      description,
      url,
      siteName: 'РАУИ',
      locale: 'ru_RU',
      images: [portalPreviewImage()],
    },
  } satisfies Metadata;
}

export function PublicPageMarkup({
  info,
  nonce,
  type = 'CollectionPage',
}: {
  info: PageInfo;
  nonce: string | null;
  type?: 'SearchResultsPage' | 'CollectionPage' | 'ContactPage' | 'WebPage';
}) {
  return (
    <script
      type="application/ld+json"
      nonce={nonce ?? undefined}
      dangerouslySetInnerHTML={{
        __html: jsonLd({
          '@context': 'https://schema.org',
          '@type': type,
          '@id': info.url,
          name: info.title,
          description: info.description,
          url: info.url,
          inLanguage: 'ru',
          isPartOf: { '@id': site + '/#website' },
        }),
      }}
    />
  );
}
