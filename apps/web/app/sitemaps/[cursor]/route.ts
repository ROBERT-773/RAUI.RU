import {
  editorialSitemap,
  publicPagesSitemap,
  professionalSitemap,
  regionCatalogSitemap,
  servicesSitemap,
  countrysideSitemap,
  sitemapData,
  sitemapCursor,
  sitemapPage,
  sitemapResponse,
  unavailableSitemap,
} from '../../../lib/sitemap';
import {
  dolgoprudnyCatalogDefinition,
  type CatalogCounts,
} from '../../../lib/region-catalog';
import { searchCatalog } from '../../../lib/server';
import { hasDolgoprudnyRentals } from '../../../lib/city-inventory';
import { regionalPages } from '../../../lib/regional-pages';
export const dynamic = 'force-dynamic';
export async function GET(
  request: Request,
  context: { params: Promise<{ cursor: string }> },
) {
  const { cursor } = await context.params;
  if (cursor === 'pages.xml') return sitemapResponse(publicPagesSitemap());
  if (cursor === 'articles.xml') return sitemapResponse(editorialSitemap());
  if (cursor === 'services.xml') return sitemapResponse(servicesSitemap());
  if (cursor === 'countryside.xml') {
    try {
      const data = (await sitemapData(
        '/v1/search/countryside/inventory',
        request.headers,
      )) as { paths: string[] };
      return sitemapResponse(countrysideSitemap(data));
    } catch {
      return unavailableSitemap();
    }
  }
  if (cursor === 'regions.xml') {
    try {
      const [counts, sale, rent] = await Promise.all([
        sitemapData('/v1/search/region-counts', request.headers),
        searchCatalog(dolgoprudnyCatalogDefinition(1)),
        hasDolgoprudnyRentals(),
      ]);
      return sitemapResponse(
        regionCatalogSitemap(
          counts as CatalogCounts,
          undefined,
          Boolean(sale?.items?.length),
          rent,
          regionalPages.map((page) => page.path),
        ),
      );
    } catch {
      return unavailableSitemap();
    }
  }
  const name = cursor.endsWith('.xml') ? cursor.slice(0, -4) : '';
  const professional = name.startsWith('professionals-');
  const id = professional ? name.slice('professionals-'.length) : name;
  if (id !== 'start' && !sitemapCursor.test(id))
    return new Response('Not found', { status: 404 });
  try {
    const query = new URLSearchParams();
    if (professional) query.set('scope', 'professionals');
    if (id !== 'start') query.set('after', id);
    const rows = (await sitemapData(
      '/v1/search/sitemap' + (query.size ? '?' + query : ''),
      request.headers,
    )) as { id: string; published_at: string }[];
    if (professional && Array.isArray(rows) && rows.length === 0)
      return new Response('Not found', {
        status: 404,
        headers: { 'cache-control': 'no-store' },
      });
    return sitemapResponse(
      professional
        ? professionalSitemap(rows, id === 'start')
        : sitemapPage(rows, id === 'start'),
    );
  } catch {
    return unavailableSitemap();
  }
}
