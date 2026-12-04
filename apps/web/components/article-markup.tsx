import { headers } from 'next/headers';
import { jsonLd } from '../lib/security';
import { site } from '../lib/server';

type ArticleInfo = {
  title: string;
  description: string;
  path: string;
  dateCreated?: string;
  datePublished?: string;
  author?: { name: string; kind: 'Organization' | 'Person' };
};

export default async function ArticleMarkup({
  title,
  description,
  path,
  dateCreated,
  datePublished,
  author,
}: ArticleInfo) {
  const incoming = await headers();
  const url = site + path;
  return (
    <script
      type="application/ld+json"
      nonce={incoming.get('x-nonce') ?? undefined}
      dangerouslySetInnerHTML={{
        __html: jsonLd({
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: title,
          description,
          url,
          mainEntityOfPage: url,
          inLanguage: 'ru',
          publisher: { '@type': 'Organization', name: 'РАУИ', url: site },
          ...(author && {
            author: { '@type': author.kind, name: author.name },
          }),
          ...(dateCreated && { dateCreated }),
          ...(datePublished && { datePublished }),
        }),
      }}
    />
  );
}
