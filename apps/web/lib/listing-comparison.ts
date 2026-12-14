import type { DescriptionFacts } from './listing-description';

// Synthetic, deliberately scoped to demonstration addresses. Never use as a live market feed.
const samples = [
  {
    city: 'Москва',
    street: 'лобачевского',
    house: '8',
    district: 'Проспект Вернадского',
    places: 'До парка — 5 мин пешком, до школы № 29 — 8 мин.',
    descriptions: [
      'Уютная квартира с мебелью и балконом рядом с метро.',
      'Светлая квартира, есть мебель и кондиционер.',
      'Сдаётся двушка в хорошем состоянии. Рядом парк, метро и школа.',
      'Двухкомнатная квартира с балконом. Установлена посудомоечная машина.',
      'Квартира с мебелью. Рядом парк, окна во двор.',
    ],
  },
  {
    city: 'Химки',
    street: 'совхозная',
    house: '16',
    district: 'Левобережный',
    places: 'До школы — 6 мин пешком, до прогулочной набережной — 10 мин.',
    descriptions: [
      'Светлая двушка, окна во двор. Рядом школа и парк.',
      'Квартира с мебелью и лоджией. Есть кондиционер.',
      'Две комнаты, есть мебель, окна выходят во двор.',
      'Квартира с лоджией рядом с парком.',
    ],
  },
];
const aliases: [RegExp, RegExp][] = [
  [/мебел/iu, /мебел/iu],
  [/балкон/iu, /балкон/iu],
  [/лоджи/iu, /лоджи/iu],
  [/парк(?:ом|а|у|е)?(?: |$)/iu, /парк(?:ом|а|у|е)?(?:[ .,]|$)/iu],
  [/посудомо/iu, /посудомо/iu],
  [/окна во двор/iu, /окна.*во двор/iu],
  [/кондиционер/iu, /кондиционер/iu],
  [/ремонт/iu, /ремонт/iu],
];
function mentioned(feature: string, text: string) {
  const alias = aliases.find(([trigger]) => trigger.test(feature));
  return alias
    ? alias[1].test(text)
    : text.toLowerCase().includes(feature.toLowerCase());
}

export function compareListings(facts: DescriptionFacts, features: string[]) {
  const address = facts.address
    .toLocaleLowerCase('ru')
    .replace(/[.,]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const sample = samples.find(
    (row) =>
      address.split(' ').includes(row.city.toLowerCase()) &&
      address.split(' ').includes(row.street),
  );
  const exact =
    sample &&
    new RegExp(
      '(?:^| )' +
        sample.street +
        ' (?:д |дом )?' +
        sample.house +
        '(?:$| (?:кв|квартира) )',
      'u',
    ).test(address);
  const places = exact ? sample.places : '';
  const rooms = Number(facts.attributes.rooms);
  const area = Number(String(facts.attributes.area).replace(',', '.'));
  if (
    !sample ||
    !['apartment', 'secondary'].includes(facts.category) ||
    !['long_rent', 'sale'].includes(facts.deal)
  ) {
    return {
      ranked: features,
      places,
      analysis:
        'Для этого объекта нет аналогов в демо-выборке. Текст составлен по вашим данным.',
    };
  }
  const peers = sample.descriptions
    .map((description, i) => ({
      description,
      area: [46, 51, 48, 54, 42][i]!,
      rooms: 2,
      deal: i === 3 || i === 4 ? 'sale' : 'long_rent',
    }))
    .filter(
      (item) =>
        item.rooms === rooms &&
        item.deal === facts.deal &&
        Math.abs(item.area - area) <= area * 0.25,
    );
  if (!peers.length)
    return {
      ranked: features,
      places,
      analysis: 'В демо-выборке нет объектов с похожими параметрами.',
    };
  const scores = features.map((feature) => ({
    feature,
    mentions: peers.filter((row) => mentioned(feature, row.description)).length,
  }));
  scores.sort((left, right) => left.mentions - right.mentions);
  const best = scores[0];
  const intro =
    sample.district +
    ' · ' +
    peers.length +
    ' ' +
    (peers.length === 1 ? 'аналог' : 'аналога');
  const insight =
    best && best.mentions === 0
      ? 'В других описаниях нет упоминания «' + best.feature + '».'
      : best && best.mentions < peers.length
        ? '«' +
          best.feature +
          '» встречается в ' +
          best.mentions +
          ' из ' +
          peers.length +
          ' описаний.'
        : 'Сравнили тексты похожих квартир.';
  return {
    ranked: scores.map((item) => item.feature),
    places,
    analysis: intro + '. ' + insight,
  };
}
