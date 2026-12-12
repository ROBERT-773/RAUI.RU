import 'server-only';
import archive from '../content/archive-articles.json';
import guides from '../content/region-guides.json';

type ArchiveEntry = (typeof archive)[number] & { author?: string };

export const archiveArticles = archive.map((article: ArchiveEntry) => ({
  ...article,
  path: '/articles/item/' + article.id,
}));

export const districts = [
  { code: 'cent', name: 'Центральный округ' },
  { code: 'sev-zapad', name: 'Северо-Западный округ' },
  { code: 'juzhn', name: 'Южный округ' },
  { code: 'sev-kavkaz', name: 'Северо-Кавказский округ' },
  { code: 'privolj', name: 'Приволжский округ' },
  { code: 'ural', name: 'Уральский округ' },
  { code: 'sibir', name: 'Сибирский округ' },
  { code: 'dalnevost', name: 'Дальневосточный округ' },
];

export const housingPriceFiles = {
  primary: '/statistics/housing/2026-q3/sred_cen_perv_3kv-2026.xlsx',
  resale: '/statistics/housing/2026-q3/sred_cen_vtor_3kv-2026.xlsx',
};

export const regionGuides = guides
  .map((guide) => {
    const slug = guide.code.replaceAll('_', '-');
    return {
      ...guide,
      slug,
      path: '/articles/regions/' + slug,
      source: 'https://rosstat.gov.ru/statistics/price',
    };
  })
  .sort((left, right) => left.name.localeCompare(right.name, 'ru'));

export function findArchivedArticle(id: string) {
  return archiveArticles.find((article) => article.id === id);
}

export function findRegionGuide(slug: string) {
  return regionGuides.find((guide) => guide.slug === slug);
}

export const guideDate = '2026-11-26';
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'long',
  timeZone: 'Europe/Moscow',
});
export function editorialDate(iso: string) {
  return dateFormat.format(new Date(iso)).replace(/\sг\.$/u, ' года');
}

export const egrnUrl = 'https://www.gosuslugi.ru/600359/1/form';
