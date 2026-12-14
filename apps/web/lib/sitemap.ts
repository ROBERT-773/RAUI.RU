import 'server-only';
import { backendFetch } from './backend';
import { site } from './server';
import { countrysideHref } from './countryside';
import { archiveArticles, regionGuides } from './editorial';
import { hotels, hotelCities } from './hotels';
import {
  dolgoprudnyCatalog,
  inventoryCatalogPaths,
  type CatalogCounts,
} from './region-catalog';
import { dealGuides, dealGuideHub, dealGuidePath } from './deal-guides';
export const sitemapPageSize = 49999;
export const sitemapCursor =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[character]!,
  );
const xml = (name: string, contents: string) => {
  const body = `<?xml version="1.0" encoding="UTF-8"?><${name} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${contents}</${name}>`;
  if (new TextEncoder().encode(body).length > 50 * 1024 * 1024)
    throw new Error('Sitemap size exceeded');
  return body;
};
function shardNames(cursors: (string | null)[], prefix: string) {
  if (
    !Array.isArray(cursors) ||
    cursors[0] !== null ||
    cursors.length > 50000 ||
    cursors
      .slice(1)
      .some(
        (cursor) => typeof cursor !== 'string' || !sitemapCursor.test(cursor),
      )
  )
    throw new Error('Sitemap partitions invalid');
  const names = cursors.map(
    (cursor) => prefix + (cursor?.toLowerCase() ?? 'start'),
  );
  if (new Set(names).size !== names.length)
    throw new Error('Sitemap partitions invalid');
  return names;
}

export function sitemapIndex(
  cursors: (string | null)[],
  origin = site,
  professionalCursors: (string | null)[] = [null],
  hasCountryside = true,
) {
  const names = [
    'pages',
    'articles',
    'hotels',
    'regions',
    'services',
    ...(hasCountryside ? ['countryside'] : []),
    ...shardNames(cursors, ''),
    ...(professionalCursors.length
      ? shardNames(professionalCursors, 'professionals-')
      : []),
  ];
  if (names.length > 50000) throw new Error('Sitemap index limit exceeded');
  return xml(
    'sitemapindex',
    names
      .map(
        (name) =>
          '<sitemap><loc>' +
          escape(origin + '/sitemaps/' + name + '.xml') +
          '</loc></sitemap>',
      )
      .join(''),
  );
}

export function professionalSitemap(
  rows: { id: string }[],
  first: boolean,
  origin = site,
) {
  if (!Array.isArray(rows) || rows.length > sitemapPageSize)
    throw new Error('Professional sitemap page invalid');
  const paths = new Set<string>();
  for (const row of rows) {
    if (typeof row?.id !== 'string' || !sitemapCursor.test(row.id))
      throw new Error('Professional sitemap ID invalid');
    paths.add('/professionals/' + row.id.toLowerCase());
  }
  if (paths.size !== rows.length)
    throw new Error('Duplicate professional sitemap ID');
  if (first && paths.size) paths.add('/professionals');
  return xml(
    'urlset',
    [...paths]
      .map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>')
      .join(''),
  );
}
export function sitemapPage(
  rows: { id: string; published_at: string }[],
  first: boolean,
  origin = site,
) {
  if (!Array.isArray(rows) || rows.length > sitemapPageSize)
    throw new Error('Sitemap page invalid');
  const seen = new Set<string>();
  const listings = rows.map((row) => {
    if (
      typeof row?.id !== 'string' ||
      !sitemapCursor.test(row.id) ||
      typeof row.published_at !== 'string' ||
      !Number.isFinite(Date.parse(row.published_at))
    )
      throw new Error('Sitemap row invalid');
    const id = row.id.toLowerCase();
    if (seen.has(id)) throw new Error('Duplicate listing sitemap ID');
    seen.add(id);
    return `<url><loc>${escape(origin + '/listings/' + id)}</loc><lastmod>${escape(new Date(row.published_at).toISOString())}</lastmod></url>`;
  });
  return xml(
    'urlset',
    (first ? `<url><loc>${escape(origin + '/')}</loc></url>` : '') +
      listings.join(''),
  );
}
export function publicPagesSitemap(origin = site) {
  const paths = [
    '/sitemap',
    '/support',
    '/support/placement-rules',
    '/support/promotion',
    '/support/xml',
    '/terms',
    '/privacy',
  ];
  return xml(
    'urlset',
    paths
      .map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>')
      .join(''),
  );
}
export function regionCatalogSitemap(
  counts: CatalogCounts,
  origin = site,
  dolgoprudnyAvailable = false,
) {
  const paths = inventoryCatalogPaths(counts);
  if (dolgoprudnyAvailable) paths.push(dolgoprudnyCatalog.path);
  return xml(
    'urlset',
    paths
      .map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>')
      .join(''),
  );
}
export function servicesSitemap(origin = site) {
  return xml(
    'urlset',
    ['/services', '/services/apartment-prices']
      .map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>')
      .join(''),
  );
}
export function countrysideSitemap(data: { paths: string[] }, origin = site) {
  if (
    !Array.isArray(data?.paths) ||
    data.paths.length > 50000 ||
    new Set(data.paths).size !== data.paths.length ||
    data.paths.some(
      (k) =>
        typeof k !== 'string' ||
        k.length > 400 ||
        !/^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)?$/.test(k),
    )
  )
    throw Error('Invalid countryside sitemap');
  return xml(
    'urlset',
    data.paths
      .map(
        (k) =>
          '<url><loc>' + escape(origin + countrysideHref(k)) + '</loc></url>',
      )
      .join(''),
  );
}
export function hotelSitemap(origin = site) {
  const paths = [
    '/hotels',
    ...hotelCities.map((city) => '/hotels/cities/' + city.slug),
    ...hotels.map((hotel) => hotel.path),
  ];
  return xml(
    'urlset',
    paths
      .map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>')
      .join(''),
  );
}
export function editorialSitemap(origin = site) {
  const paths = [
    '/articles',
    '/articles/regions',
    dealGuideHub,
    ...dealGuides.map(dealGuidePath),
    '/news',
    ...archiveArticles.map((article) => article.path),
    ...regionGuides.map((guide) => guide.path),
  ];
  return xml(
    'urlset',
    paths
      .map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>')
      .join(''),
  );
}
export async function sitemapData(
  target: string,
  incoming: Headers,
): Promise<unknown> {
  const response = await backendFetch(target, incoming);
  if (!response.ok) throw new Error('Sitemap unavailable');
  return response.json();
}
export const sitemapResponse = (body: string) =>
  new Response(body, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
export const unavailableSitemap = () =>
  new Response('Sitemap unavailable', {
    status: 503,
    headers: { 'cache-control': 'no-store' },
  });
