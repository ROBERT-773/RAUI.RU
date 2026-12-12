import articles from '../content/deal-guides.json';

type Section = { heading: string; paragraphs: string[]; sources?: string[] };
type Guide = {
  slug: string;
  group: string;
  title: string;
  summary: string;
  publishedAt?: string;
  sections: Section[];
  related: string[];
  form?: { file: string; label: string };
};

export const dealGuideHub = '/articles/sdelka';
export const dealGuideDate = '2026-11-26';
export const dealGuides: Guide[] = articles;
export const dealGuideGroups = [
  { code: 'checks', label: 'Проверка недвижимости' },
  { code: 'purchase', label: 'Покупка квартиры' },
  { code: 'rent', label: 'Наём квартиры' },
];
export const dealGuidePath = (guide: Guide) => dealGuideHub + '/' + guide.slug;
export function findDealGuide(slug: string) {
  return dealGuides.find((guide) => guide.slug === slug);
}
export function guideForListing(
  category: string,
  deal: string,
  market?: unknown,
) {
  if (category !== 'apartment' && category !== 'secondary') return undefined;
  if (deal === 'long_rent') return findDealGuide('naem-i-opis');
  if (
    deal === 'sale' &&
    !['new', 'new_build', 'primary', 'новостройка', 'первичный'].includes(
      String(market ?? '').toLowerCase(),
    )
  ) {
    return findDealGuide('proverka-kvartiry');
  }
}

const civil = 'https://www.consultant.ru/document/cons_doc_LAW_9027/';
const sources: Record<string, { label: string; href: string }> = {
  gisHousing: {
    label: 'Проверить дом в ГИС ЖКХ',
    href: 'https://dom.gosuslugi.ru/#!/houses',
  },
  cadastreMap: {
    label: 'Открыть кадастровую карту НСПД',
    href: 'https://nspd.gov.ru/map',
  },
  newBuildProjects: {
    label: 'Проверить новостройку на наш.дом.рф',
    href: 'https://наш.дом.рф/сервисы/проверка_новостроек',
  },
  egrn: {
    label: 'Заказать выписку из ЕГРН на Госуслугах',
    href: 'https://www.gosuslugi.ru/600359/1/form',
  },
  rrServices: {
    label: 'Электронные сервисы Росреестра',
    href: 'https://rosreestr.gov.ru/eservices/services/',
  },
  rrOwner: {
    label: 'Как получить сведения о правообладателе — Росреестр Татарстана',
    href: 'https://rosreestr.tatarstan.ru/index.htm/news/2518837.htm',
  },
  rrBuyer: {
    label: 'Рекомендации Росреестра Татарстана по проверке квартиры',
    href: 'https://rosreestr.tatarstan.ru/index.htm/news/2456312.htm',
  },
  trust: {
    label: 'Проверить доверенность в реестре ФНП',
    href: 'https://www.reestr-dover.ru/',
  },
  chamber: {
    label: 'Федеральная нотариальная палата о проверке доверенностей',
    href: 'https://cni.notariat.ru/tpost/2fhgtypv31-pravovie-garantii-notariata-itogi-2025-g',
  },
  civilSale: {
    label: 'Продажа недвижимости (§ 7 главы 30 ГК РФ)',
    href: civil + '01aaf720da0073c8d15e1366816cbc58aecfeefb/',
  },
  civilForm: {
    label: 'Форма договора продажи (ст. 550 ГК РФ)',
    href: civil + '566092180f43720ee69c92f0f57439b4f33c32fc/',
  },
  situations: {
    label: 'Подобрать документы в сервисе Росреестра «Жизненные ситуации»',
    href: 'https://rosreestr.gov.ru/eservices/services/life_situation',
  },
  gosReg: {
    label: 'Кадастровый учёт и регистрация прав на Госуслугах',
    href: 'https://www.gosuslugi.ru/600777/1/form',
  },
  civilReg: {
    label: 'Регистрация перехода права (ст. 551 ГК РФ)',
    href: civil + '15de7d7f32ed75647dd8e11602ce7fa8c4b5bb8b/',
  },
  civilAct: {
    label: 'Передача недвижимости (ст. 556 ГК РФ)',
    href: civil + '3e859336194c50096387c5694f99883bed271e78/',
  },
  civilRent: {
    label: 'Форма договора найма (ст. 674 ГК РФ)',
    href: civil + '8d0fbbb4be16240fc09d284d860231b97adca02c/',
  },
  civilRentFee: {
    label: 'Плата за жилое помещение (ст. 682 ГК РФ)',
    href: civil + '4adc88d42d3a9d0cdb82cc45af5aa4ac44514980/',
  },
};

export function dealSource(id: string) {
  const source = sources[id];
  if (!source) throw new Error('Unknown transaction guide source: ' + id);
  return source;
}
