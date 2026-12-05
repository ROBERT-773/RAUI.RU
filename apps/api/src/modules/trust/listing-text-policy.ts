type ListingTextField = 'title' | 'description';

export interface ListingTextIssue {
  section: 'description';
  field: ListingTextField;
  code: string;
  reason: string;
  range?: { start: number; end: number };
}

interface ListingTextInput {
  title: string;
  description: string;
  price?: number | string | null;
  categoryCode?: string;
  attributes?: Record<string, unknown>;
}

const contactPhone = [
  /(?<![\p{L}\d:])\+7(?:[ ().-]*\d){10}(?![\d:])/u,
  /(?<![\p{L}\d:])8[3489]\d{9}(?![\d:])/u,
  /(?<![\p{L}\d:])(?:8[ .-]*(?:\(\d{3}\)[ .-]*\d{3}|\d{3}[- .]\d{3})|\(\d{3}\) ?\d{3})[- .]\d{2}[- .]\d{2}(?![\d:])/u,
  /(?<!\p{L})(?:телефон[уам]?|звоните|наб(е|и)рите|номер телефона)[ :+.()-]{0,8}(?:[78][ ().-]*)?(?:[1-9]\d{2}|\([1-9]\d{2}\))(?:[ ().-]*\d){7}(?![\d:])/u,
];
const messenger = String.raw`(?:телеграм\p{L}*|telegram|whatsapp|ватсап\p{L}*|вацап\p{L}*|viber|вайбер\p{L}*|вконтакте|max|макс)`;
const externalContact = [
  /(?:https?:\/\/|www\.)[^\s<]+/u,
  /(?<![\p{L}\p{N}@.-])(?:[\p{L}\p{N}][\p{L}\p{N}-]*\.)+(?:ru|рф|su|com|net|org|io|me|biz|info|site|online|pro|app)(?![\p{L}\p{N}-])/u,
  /[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/u,
  /(?<![\p{L}\d])@[a-z\d_]{3,}(?![a-z\d_])/u,
  new RegExp(
    String.raw`(?<!\p{L})(?:пишите|напишите|звоните|связаться|контакты|в личку)(?!\p{L})(?:\s+(?:мне|нам|агенту|собственнику))?[ :] *(?:в |через )?${messenger}(?!\p{L})`,
    'u',
  ),
  new RegExp(
    String.raw`(?<!\p{L})${messenger}\s*:\s*@?[a-z\d_]{3,}(?![a-z\d_])`,
    'u',
  ),
];
const abusiveLanguage = [
  /(?<!\p{L})(?:бля(?:дь|ть|ди|дск\p{L}*)|пизд\p{L}*|ху(?:й\p{L}*|ев\p{L}*|йн\p{L}*|и(?:ли|ща))|(?:[оеуы]|по|за|вы|про|от|на|под|пере|раз|объ|съ|дое)?[её]б(?:ан\p{L}*|ать\p{L}*|ал[аио]?|ет|у|ись|лив\p{L}*)|(?:мудак|мудил|долбо[её]б)\p{L}*)(?!\p{L})/u,
  /(?<!\p{L})(?:идиот(?:а|ов|ам|ы)?|дебил(?:а|ов|ам|ы)?|тупиц[аеуы]|урод(?:а|ов|ам|ы)?)(?!\p{L})/u,
];
const unrelatedPromotion = [
  /(?<!\p{L})(?:подпишитесь|подписывайтесь)[^.!?\n]{0,30}(?:канал|аккаунт|блог|рассылку)/u,
  /(?<!\p{L})(?:промокод|партнерская ссылка|реферальная ссылка)(?!\p{L})/u,
  /(?<!\p{L})(?:закажите|купите|продаем|продаю|предлагаем)[^.!?\n]{0,30}(?:подписку|товары с доставкой|криптовалюту|онлайн-курс|ставки на спорт|услуги по продвижению)(?!\p{L})/u,
];

const group = String.raw`(?:славян(?:е|ам|ами|ах|ской национальности)?|неславян\p{L}*|(?:не)?русск(?:ие|их|им|ой национальности|ого происхождения)|граждан\p{L}* (?:рф|россии|снг|[а-я]+стана)|россиян\p{L}*|иностранц\p{L}*|мигрант\p{L}*|азиат\p{L}*|кавказц\p{L}*|узбек\p{L}*|таджик\p{L}*|киргиз\p{L}*|евре\p{L}*|мусульман\p{L}*|христиан\p{L}*|православн\p{L}*|иуде\p{L}*|буддист\p{L}*|атеист\p{L}*)`;
const discriminatoryCondition = [
  new RegExp(
    String.raw`(?<!\p{L})(?:(?<!не )только|исключительно|строго|никаких) ${group}(?!\p{L})`,
    'u',
  ),
  new RegExp(
    String.raw`(?:^|[.!?;\n,]\s*|(?<!\p{L})(?:сда[ею]м?|заселя[ею]м?) )без ${group}(?!\p{L})`,
    'u',
  ),
  new RegExp(
    String.raw`(?<!\p{L})${group}(?!\p{L})[^.!?\n]{0,20}(?:не сда(?:ю|ем|ются)|не заселя\p{L}*|не рассматрива\p{L}*|не принима\p{L}*|отказ(?:ываем)?)(?!\p{L})`,
    'u',
  ),
  /(?<!\p{L})(?:отказ(?:ываем)?|(?:есть|применяются|действуют) ограничения|отбираем)\s+по\s+(?:национальности|религии|вероисповеданию)(?!\p{L})/u,
  /(?<!\p{L})(?<!не )(?:только|исключительно|строго)\s+(?:людям|семьям|арендаторам|жильцам)\s+\p{L}+\s+(?:вероисповедания|национальности|происхождения)(?!\p{L})/u,
];

const prohibitedOffer = [
  /(?<!\p{L})(?<!не )(?:прода[ею]м?|продам|продается|купите|куплю|доставим|торгуем|ищу|предлага[ею]м?) +(?:(?:купить|заказать|оптом|недорого|доставку|новое) +){0,3}(?:наркотик\p{L}*|огнестрельное оружие|оружи[еяюем]+|боеприпас\p{L}*|интим(?:ные)? услуги|сексуальные услуги)(?!\p{L})/u,
  /(?<!\p{L})(?<!не )(?:призыва\p{L}*\s+к\s+(?:насилию|теракт\p{L}*|террор\p{L}*)|присоединя\p{L}* к террорист\p{L}*(?:\s+организаци\p{L}*)?|вербуем[^.!?\n]{0,25}террорист\p{L}*|поддержите террорист\p{L}*|оказыва\p{L}* (?:интим(?:ные)?|сексуальные) услуги)(?!\p{L})/u,
  /(?<!\p{L})(?<!не )(?:поджигайте|подожгите|взрывайте|взорвите)\s+(?:квартир\p{L}*|дом\p{L}*|здани\p{L}*|машин\p{L}*)(?!\p{L})/u,
];

const threatVerb = String.raw`(?:убью|убьем|зарежу|зарежем|застрелю|застрелим|изобью|изобьем|покалечу|покалечим)`;
const directThreat = [
  new RegExp(
    String.raw`(?<!\p{L})(?<!не )(?:${threatVerb} (?:вас|тебя|вашу семью)|(?:вас|тебя|вашу семью) ${threatVerb})(?!\p{L})`,
    'u',
  ),
];

const textRules = [
  {
    code: 'phone',
    patterns: contactPhone,
    reason: 'Перенесите номер телефона в раздел «Контакты».',
  },
  {
    code: 'external_contact',
    patterns: externalContact,
    reason: 'Уберите ссылки и сторонние контакты из текста объявления.',
  },
  {
    code: 'abusive_language',
    patterns: abusiveLanguage,
    reason: 'Уберите ненормативную лексику и оскорбления из текста объявления.',
  },
  {
    code: 'unrelated_promo',
    patterns: unrelatedPromotion,
    reason:
      'Уберите рекламу сторонних товаров, услуг и каналов из текста объявления.',
  },
  {
    code: 'discriminatory_condition',
    patterns: discriminatoryCondition,
    reason:
      'Уберите ограничения по национальности, гражданству или вероисповеданию.',
  },
  {
    code: 'threat',
    patterns: directThreat,
    reason: 'Уберите угрозы из текста объявления.',
  },
  {
    code: 'prohibited_offer',
    patterns: prohibitedOffer,
    reason:
      'Уберите предложения запрещённых товаров и услуг и призывы к насилию.',
  },
];

const quantity = String.raw`(\d+(?:[.,]\d+)?)`;
const squareMeters = String.raw`(?:м2|кв\.?\s*м|квадратн\p{L}+\s+метр\p{L}*)`;
const landUnit = String.raw`(${squareMeters}|сот(?:ка|ки|ок))`;
const term = String.raw`[ \t:=–—-]*`;

const facts = [
  {
    key: 'area',
    name: 'общую площадь',
    patterns: [
      new RegExp(
        String.raw`(?<!\p{L})(?:общая площадь|площадь (?:квартиры|дома|объекта|помещения))${term}${quantity}\s*${squareMeters}(?![\p{L}\d])`,
        'gu',
      ),
    ],
  },
  {
    key: 'living_area',
    name: 'жилую площадь',
    patterns: [
      new RegExp(
        String.raw`(?<!\p{L})жилая площадь${term}${quantity}\s*${squareMeters}(?![\p{L}\d])`,
        'gu',
      ),
    ],
  },
  {
    key: 'kitchen_area',
    name: 'площадь кухни',
    patterns: [
      new RegExp(
        String.raw`(?<!\p{L})(?:площадь кухни|кухня)${term}${quantity}\s*${squareMeters}(?![\p{L}\d])`,
        'gu',
      ),
    ],
  },
  {
    key: 'land_area',
    name: 'площадь участка',
    patterns: [
      new RegExp(
        String.raw`(?<!\p{L})(?:площадь участка|участок)${term}${quantity}\s*${landUnit}(?![\p{L}\d])`,
        'gu',
      ),
    ],
  },
  {
    key: 'rooms',
    name: 'число комнат',
    patterns: [
      /(?<![\d.,])(\d{1,2})[- ](?:комнатн\p{L}*|комн\.)(?:\s+(?:квартир|дом|апартамент)\p{L}*)?(?!\p{L})/gu,
      /(?<![\d.,])(\d{1,2})\s+комнат(?:а|ы)?(?!\p{L})(?!\s+(?:в доме|в здании|из|и))/gu,
    ],
  },
  {
    key: 'floor',
    name: 'этаж',
    patterns: [
      /(?<![\d.,/])(\d{1,3})(?:-(?:м|й|ом|ый))?\s+этаж(?:е)?(?!\p{L})(?!\s+(?:занимает|отведен|в здании|(?:находится|располагается|расположен\p{L}*)\s+(?:магазин|кафе|офис|парковк\p{L}*|аптек\p{L}*|вход\p{L}*))(?!\p{L}))/gu,
      /(?<!\p{L})этаж[ :]+(\d{1,3})(?!\d|[.,]\d)/gu,
      /(?<![\d.,])(\d{1,3})\/\d{1,3}\s+этаж(?!\p{L})/gu,
    ],
  },
  {
    key: 'floors',
    name: 'этажность',
    patterns: [
      /(?<!\p{L})этажность[ :]+(\d{1,3})(?!\d)/gu,
      /(?<![\d.,])\d{1,3}(?:-(?:м|й|ом|ый))?\s+этаж(?:е)?\s+из\s+(\d{1,3})(?!\d)/gu,
      /(?<![\d.,])\d{1,3}\/(\d{1,3})\s+этаж(?!\p{L})/gu,
    ],
  },
  {
    key: 'price',
    name: 'цену',
    patterns: [
      /(?<!\p{L})цена[ :=–—-]*(\d{1,3}(?: \d{3})+|\d+(?:[.,]\d+)?)\s*(?:(млн\.?|тыс\.?)(?:\s*(?:₽|руб(?:\.|лей|ля)?|р\.))?|₽|руб(?:\.|лей|ля)?|р\.)(?!\p{L})/gu,
    ],
  },
];

function normalizedText(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[‐‑‒–−]/g, '-')
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[\p{Zs}\t]+/gu, ' ');
}

function knownNumber(value: unknown): number | undefined {
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || value.trim() === '')
  )
    return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const unitPriceSuffix = new RegExp(
  String.raw`^\s*(?:(?:/|за\s+)\s*${squareMeters}(?!\p{L})|(?:в|за)\s+(?:сутки|день|месяц|год)(?!\p{L}))`,
  'u',
);

function isUnambiguous(text: string, match: RegExpMatchArray, key: string) {
  const index = match.index ?? 0;
  const before =
    text
      .slice(0, index)
      .split(/[.!?;\n]/)
      .at(-1) ?? '';
  const after =
    text.slice(index + match[0].length).split(/[!?;\n]/, 1)[0] ?? '';
  return (
    !/(?<!\p{L})(?:около|примерно|порядка|вблизи|соседн\p{L}*|другой объект|от|до)\s*$/u.test(
      before,
    ) &&
    !/(?<!\p{L})(?:рядом (?:есть|находится)|в соседн\p{L}*|у соседн\p{L}*|в другом объекте|на выбор)(?!\p{L})/u.test(
      before,
    ) &&
    !/^(?:\s*[/–—-]\s*\d|\s*[-–—]\s*й|\s+(?:за (?:соседн|друг)|в соседн|на выбор|в другом|по округлению|с округлением))/u.test(
      after,
    ) &&
    (key !== 'price' || !unitPriceSuffix.test(after))
  );
}

function textIssue(
  field: ListingTextField,
  source: string,
  normalized: string,
  match: RegExpMatchArray,
  code: string,
  reason: string,
): ListingTextIssue {
  const start = match.index ?? 0;
  const end = start + match[0].length;
  // Only return offsets that are valid for the original editor value.
  const hasRange =
    normalizedText(source.slice(0, start)) === normalized.slice(0, start) &&
    normalizedText(source.slice(start, end)) === match[0];
  return {
    section: 'description',
    field,
    code,
    reason,
    ...(hasRange && { range: { start, end } }),
  };
}

function factIssues(
  fields: Pick<ListingTextInput, 'attributes' | 'price' | 'categoryCode'>,
  field: ListingTextField,
  source: string,
  text: string,
) {
  const land =
    fields.categoryCode === 'land' ||
    (fields.categoryCode === 'commercial' &&
      fields.attributes?.commercial_property_type === 'Коммерческая земля');
  return facts.flatMap(({ key, name, patterns }): ListingTextIssue[] => {
    const recorded =
      key === 'price'
        ? fields.price
        : key === 'land_area' && land
          ? (fields.attributes?.land_area ?? fields.attributes?.area)
          : fields.attributes?.[key];
    const expected = knownNumber(recorded);
    if (expected === undefined) return [];
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const [, number, unit] = match;
        if (!number || !isUnambiguous(text, match, key)) continue;
        const claimed =
          Number(number.replaceAll(' ', '').replace(',', '.')) *
          (unit?.startsWith('млн')
            ? 1_000_000
            : unit?.startsWith('тыс')
              ? 1_000
              : unit?.startsWith('сот')
                ? 100
                : 1);
        if (Math.abs(claimed - expected) > 0.01)
          return [
            textIssue(
              field,
              source,
              text,
              match,
              'fact_mismatch',
              `Сверьте ${name} в тексте с указанными параметрами объявления.`,
            ),
          ];
      }
    }
    return [];
  });
}

const listingTextFields = ['title', 'description'] as const;

export function listingTextIssues(input: ListingTextInput): ListingTextIssue[] {
  const issues: ListingTextIssue[] = [];
  const contradictions: ListingTextIssue[] = [];
  for (const field of listingTextFields) {
    const source = input[field];
    const text = normalizedText(source);
    for (const { code, reason, patterns } of textRules) {
      for (const pattern of patterns) {
        const match = pattern.exec(text);
        if (!match) continue;
        issues.push(textIssue(field, source, text, match, code, reason));
        break;
      }
    }
    contradictions.push(...factIssues(input, field, source, text));
  }
  return [...issues, ...contradictions].slice(0, 6);
}

export function listingTextPriceIssues(
  input: Pick<ListingTextInput, 'title' | 'description'> & {
    price: number | string | null;
  },
): ListingTextIssue[] {
  return listingTextFields.flatMap((field) =>
    factIssues(
      { price: input.price },
      field,
      input[field],
      normalizedText(input[field]),
    ),
  );
}
