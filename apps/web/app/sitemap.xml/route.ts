import {
  sitemapData,
  sitemapIndex,
  sitemapPageSize,
  sitemapResponse,
  unavailableSitemap,
} from '../../lib/sitemap';
export const dynamic = 'force-dynamic';

async function partitions(target: string, headers: Headers) {
  const data = (await sitemapData(target, headers)) as {
    pageSize: number;
    cursors: (string | null)[];
    hasCountryside?: boolean;
    hasProfiles?: boolean;
  };
  if (data.pageSize !== sitemapPageSize || !Array.isArray(data.cursors))
    throw new Error('Sitemap partitions invalid');
  return data;
}

export async function GET(request: Request) {
  try {
    const target = '/v1/search/sitemap/partitions';
    const [listings, professionals] = await Promise.all([
      partitions(target, request.headers),
      partitions(target + '?scope=professionals', request.headers),
    ]);
    return sitemapResponse(
      sitemapIndex(
        listings.cursors,
        undefined,
        professionals.hasProfiles === false ? [] : professionals.cursors,
        listings.hasCountryside !== false,
      ),
    );
  } catch {
    return unavailableSitemap();
  }
}
