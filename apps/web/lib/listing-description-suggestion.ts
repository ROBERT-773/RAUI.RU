const propertyNames = {
  apartment: 'квартира',
  room: 'комната',
  house: 'дом',
  land: 'участок',
  commercial: 'коммерческое помещение',
  garage: 'место для парковки',
} as const;

const dealPhrases = {
  sale: 'Продаётся',
  long_rent: 'Сдаётся',
  short_rent: 'Посуточно сдаётся',
} as const;

type SuggestionInput = {
  facts: string;
  deal: keyof typeof dealPhrases;
  propertyType: keyof typeof propertyNames | '';
  area?: number | undefined;
};

const formatArea = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const lengthLimit = 4_000;
const contact = 'Свяжитесь, чтобы узнать подробности.';

export function suggestListingDescription({
  facts,
  deal,
  propertyType,
  area,
}: SuggestionInput): string {
  const details = facts
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[•*–—-]|\d{1,2}[.)])\s+/u, '')
        .replace(/\s+/g, ' '),
    )
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .map((line) => {
      const sentence = line.replace(/^[а-яё]/u, (letter) =>
        letter.toLocaleUpperCase('ru-RU'),
      );
      return /[.!?…][»”’'"\])]*$/u.test(sentence)
        ? sentence
        : sentence.replace(/[,;:]+$/, '') + '.';
    })
    .join(' ');
  if (!details) return '';

  const areaInFacts = /(?:^|\s)(?:площадь|метраж)\s*[:–—-]?\s*\d/iu.test(
    details,
  );
  const areaPhrase =
    area !== undefined && Number.isFinite(area) && area >= 0.005 && !areaInFacts
      ? ` площадью ${formatArea.format(area)} м²`
      : '';
  const lead = `${dealPhrases[deal]} ${propertyType ? propertyNames[propertyType] : 'объект недвижимости'}${areaPhrase}.`;
  const remaining = lengthLimit - lead.length - contact.length - 4;
  if (details.length <= remaining) return `${lead}\n\n${details}\n\n${contact}`;

  const shortened = details
    .slice(0, remaining - 1)
    .replace(/[\uD800-\uDBFF]$/u, '')
    .trimEnd();
  const wordBreak = shortened.lastIndexOf(' ');
  const clipped =
    wordBreak > shortened.length - 80
      ? shortened.slice(0, wordBreak)
      : shortened;
  return `${lead}\n\n${clipped.trimEnd()}…\n\n${contact}`;
}
