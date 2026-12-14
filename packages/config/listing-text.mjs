const terms = {
  extremism: [
    'терроризм',
    'терроризма',
    'террорист',
    'террористы',
    'террористов',
    'теракт',
    'теракты',
    'экстремизм',
    'экстремизма',
    'экстремисты',
    'экстремистов',
    'нацизм',
    'призываю к насилию',
    'призываем к насилию',
    'призыв к насилию',
    'призываю убивать',
    'призываем убивать',
    'убейте всех',
    'смерть всем',
    'разжигание ненависти',
    'экстремистские лозунги',
  ],
  weapons: [
    'оружие',
    'оружия',
    'оружием',
    'оружии',
    'огнестрел',
    'травмат',
    'травмата',
    'травматы',
    'травматом',
    'травматов',
    'ствол',
    'ствола',
    'стволы',
    'стволов',
    'стволом',
    'патроны',
    'патронов',
    'патронами',
    'боеприпасы',
    'боеприпасов',
    'пистолет',
    'пистолеты',
    'пистолета',
    'пистолетов',
    'ружье',
    'ружья',
  ],
  drugs: [
    'наркотик',
    'наркотики',
    'наркотиков',
    'наркотиками',
    'наркота',
    'наркошоп',
    'закладки',
    'закладку',
    'закладка',
    'закладок',
    'закладчик',
    'закладчики',
    'соль',
    'соли',
    'спайс',
    'спайса',
    'спайсы',
    'мефедрон',
    'кокаин',
    'героин',
    'амфетамин',
    'марихуана',
    'гашиш',
    'каннабис',
    'метамфетамин',
    'наркотические вещества',
    'запрещенные вещества',
    'продажа наркоты',
    'спайсом',
    'zakladki',
  ],
  adult_services: [
    'досуг',
    'досуга',
    'индивидуалка',
    'индивидуалки',
    'индивидуалок',
    'эскорт',
    'эскорта',
    'эскортные услуги',
    'эскорт услуги',
    'escort',
    'eskort',
    'массаж с продолжением',
    'интим услуги',
    'интимные услуги',
    'интим',
    'услуги интимного характера',
    'эротический массаж',
    'проституция',
    'проститутка',
    'проститутки',
    'девушки по вызову',
  ],
  gambling: [
    'казино',
    'casino',
    'kazino',
    'казино онлайн',
    'онлайн казино',
    'букмекер',
    'букмекеры',
    'букмекерская контора',
    'букмекерские конторы',
    'букмекерской конторы',
    'ставки на спорт',
    'игровые автоматы',
    'онлайн слоты',
    'фриспины',
    'bookmaker',
    'sportsbook',
    '1xbet',
  ],
  pyramid: [
    'финансовая пирамида',
    'финансовые пирамиды',
    'финансовую пирамиду',
    'финансовой пирамиды',
    'финансовой пирамиде',
    'хайп проект',
    'hyip',
    'ponzi',
    'удвоим вклад',
    'удвоим ваш вклад',
    'удвоим ваши деньги',
    'гарантированный доход без риска',
    'гарантированная прибыль без риска',
    'заработок на привлечении участников',
  ],
};

const equivalents = {
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
  u: 'и',
  i: 'и',
  0: 'о',
  3: 'з',
  4: 'ч',
  6: 'б',
  і: 'и',
  ї: 'и',
  α: 'а',
  ο: 'о',
  ρ: 'р',
  ӏ: 'л',
};
const fold = (s) => s.replace(/[a-z0346іїαορӏ]/gu, (c) => equivalents[c] ?? c);
const compact = (s) => s.replace(/(.)\1+/gu, '$1');
const key = (s) => compact(fold(s.replace(/[^\p{L}\p{N}]/gu, '')));
const lookup = new Map();
const prefixes = new Set();
for (const category of Object.keys(terms)) {
  for (const phrase of terms[category]) {
    const term = key(phrase);
    lookup.set(term, category);
    for (let i = 1; i < term.length; i++) prefixes.add(term.slice(0, i));
  }
}

const treatment = key('массаж с продолжением');
// Exceptions are specific to a single match. Never exempt the rest of the ad.
function ordinaryUse(match, before, after) {
  if (match.startsWith('ствол'))
    return /^(дерев[ао]|деревьев|сосны|дуба|мусоропровода|шахты|лифта)( |$)/u.test(
      after,
    );
  if (match.startsWith('патрон'))
    return /^(для |под )?(ламп|светильник|люстр|электрич)/u.test(after);
  if (match.startsWith('пистолет'))
    return (
      /^(для пены|для герметика|для монтажной пены)( |$)/u.test(after) ||
      /(?:монтажный|строительный|клеевой)$/u.test(before)
    );
  if (match.startsWith('заклад'))
    return (
      /^(фундамент|коммуникаци|кабел|труб|проводк|ипотек|документ|здани|дома|в браузер)/u.test(
        after,
      ) ||
      (/(?:^| )(добавить|добавьте|сохранить|сохраните) в$/u.test(before) &&
        match === 'закладки')
    );
  if (match === 'соль' || match === 'соли')
    return (
      /^(для (посудомоечной|посудомойки|очистки|умягчения|фильтра)|илецк|вычегодск|и перец)/u.test(
        after,
      ) ||
      /(?:^| )(пищевая|поваренная|морская|гималайская|пищевой|морской)$/u.test(
        before,
      )
    );
  if (match === 'досуг' || match === 'досуга')
    return (
      /(?:^| )(семейный|детский|активный|спортивный|культурный|семейного|детского|активного|спортивного|культурного|центр|центры|организации|места|зона|зоны|для)$/u.test(
        before,
      ) ||
      /^(детей|ребенка|подростков|семьи|для детей|для всей семьи)( |$)/u.test(
        after,
      )
    );
  if (match === treatment)
    return (
      /^(курса лечения|курса реабилитации)( |$)/u.test(after) &&
      /(?:^| )медицинская клиника( |$)/u.test(before)
    );
  return false;
}

const gamblingHosts = [
  'casino',
  'казино',
  'kazino',
  'букмекер',
  'bookmaker',
  'xbet',
  'sportbet',
  'sportsbook',
  'betting',
  'betcity',
  'vulkanclub',
].map(key);
const pyramidHosts = [
  'hyip',
  'ponzi',
  'fastprofit',
  'investpyramid',
  'пирамидныйдоход',
].map(key);

function normalize(input) {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cf}\p{Mn}]/gu, '')
    .replaceAll('ё', 'е');
}
export function prohibitedText(input, partnerBankHosts, decodeHost) {
  const clean = normalize(input);
  let linked = null;
  const text = clean.replace(/[^\s<>"«»(),;]+/gu, (raw) => {
    if (!raw.includes('.') || !/\.[\p{L}\p{N}]/u.test(raw)) return raw;
    let url;
    try {
      url = new URL(/^https?:\/\//.test(raw) ? raw : 'https://' + raw);
    } catch {
      return raw;
    }
    const authority = raw
      .replace(/^https?:\/\//u, '')
      .split(/[/?#]/u)[0]
      .split('@')
      .pop();
    const host = key(decodeHost ? decodeHost(url.hostname) : authority);
    if (gamblingHosts.some((marker) => host.includes(marker)))
      linked = 'gambling';
    const partner =
      partnerBankHosts?.has(url.hostname) &&
      raw.startsWith('https://') &&
      !url.port &&
      !url.username &&
      !url.password;
    if (!partner && pyramidHosts.some((marker) => host.includes(marker)))
      linked = 'pyramid';
    if (partner)
      return ' ' + url.pathname + ' ' + url.search + ' ' + url.hash + ' ';
    return raw;
  });
  if (linked) return linked;
  const words =
    fold(text.replace(/(?<=\p{L})@(?=\p{L})/gu, 'а')).match(
      /[\p{L}\p{N}]+/gu,
    ) ?? [];
  const tokens = words.map(compact);
  for (let start = 0; start < words.length; start++) {
    let combined = '';
    for (let end = start; end < words.length; end++) {
      combined += tokens[end];
      const category = lookup.get(combined);
      if (
        category &&
        !ordinaryUse(
          combined,
          words.slice(Math.max(start - 4, 0), start).join(' '),
          words.slice(end + 1, end + 4).join(' '),
        )
      )
        return category;
      if (!prefixes.has(combined)) break;
    }
  }
  return null;
}
const topics = {
  extremism: 'Уберите экстремистские высказывания.',
  weapons: 'Уберите упоминания оружия.',
  drugs: 'Уберите упоминания наркотиков.',
  gambling: 'Уберите рекламу азартных игр.',
  pyramid: 'Уберите рекламу финансовых пирамид.',
  adult_services: 'Уберите предложения интимных услуг.',
};

const insulting =
  /^(?:хуй|ху[еяиюё][а-я]*|[уе]бан[а-я]*|ебать|еб[ау]т[а-я]*|ебло|ебаш[а-я]*|бля(?:д[ьи]|ть)?|пизд[а-я]+|пидор[а-я]*|муда[кч][а-я]*|дебил[а-я]*|идиот[а-я]*|сука|суки|сучка|урод(?:ы|ина)?|ублюд(?:ок|ки)|говно|шлюха|тварь|долбоеб[а-я]*)$/u;
const abusiveTerms = [
  'хуй',
  'пизда',
  'блядь',
  'блять',
  'сука',
  'мудак',
  'идиот',
  'дебил',
  'ебать',
  'долбоеб',
  'пидор',
  'урод',
  'тварь',
].map(key);
const abusive = new Set(abusiveTerms);
const abbreviated = new Set(
  abusiveTerms.flatMap((word) =>
    Array.from({ length: word.length - 1 }, (_, i) => word.slice(0, i + 1)),
  ),
);
function hasInsult(words) {
  for (let i = 0; i < words.length; i++) {
    if (insulting.test(words[i])) return true;
    let token = '';
    for (let j = i; j < words.length; j++) {
      token += compact(words[j]);
      if (abusive.has(token)) return true;
      if (!abbreviated.has(token)) break;
    }
  }
  return false;
}

const digits = new Map([
  ['ноль', '0'],
  ['нуль', '0'],
  ['один', '1'],
  ['два', '2'],
  ['три', '3'],
  ['четыре', '4'],
  ['пять', '5'],
  ['шесть', '6'],
  ['семь', '7'],
  ['восемь', '8'],
  ['девять', '9'],
]);
function hasPhone(text) {
  const value = text.replace(
    /[a-zа-я]+/gu,
    (part) =>
      digits.get(part) ??
      (/^[oо]+$/u.test(part) ? '0'.repeat(part.length) : part),
  );
  // Do not mistake prices, areas or postal codes for contacts.
  const numbers = value.matchAll(/\+?\d(?:[ \t()./–—_-]*\d)+/gu);
  for (const { 0: candidate, index } of numbers) {
    if (
      /^(?:\d{1,2}(?: \d{3}){3}|\d{10,11})$/u.test(candidate) &&
      /^\s*(?:₽|руб(?:\.|лей|ля|ль)?(?![а-я])|€|\$)/u.test(
        value.slice(index + candidate.length),
      )
    )
      continue;
    const number = candidate.replace(/\D/gu, '');
    if (/^(?:[78][3489]\d{9}|(?:9\d\d|495|499|812|800)\d{7})$/u.test(number))
      return true;
  }
  return /(?:тел(?:ефон)?|номер|звоните|whatsapp|ватсап|пишите)[ .:+()-]{0,10}\d(?:[ .()-]{0,4}\d){6,}/u.test(
    value,
  );
}

const externalLink =
  /(?:https?|ftp)\s*:\s*\/|(?:^|[^\p{L}\d])www\s*\.|(?:^|[^\p{L}\d-])(?:[\p{L}\d-]{1,63}\.){1,8}(?:рф|рус|онлайн|[a-z]{2,24})(?![\p{L}\d-])|(?:^|[\s(])@[a-z\d_]{4,}/iu;
const spam =
  /(?:быстрый заработок|заработок (?:в интернете|без вложений)|деньги без вложений|подпишись на канал|подписывайтесь на (?:наш |мой )?канал|раскрутка аккаунтов|(?:^| )спам(?: |$)|массовая рассылка|накрутка подписчиков|кликай сюда|переходи(?:те)? по ссылке)/u;
const agitation =
  /(?:^| )(?:агитация|агитирую|политическая агитация|политическая реклама|предвыборная кампания|голосуй(?:те)? (?:за|против)|проголосуй(?:те)? (?:за|против)|поддержи(?:те)? кандидата|политическая партия|вступай(?:те)? в партию|выходи(?:те)? на митинг|политические лозунги|выборы президента|политика)(?: |$)/u;

export function descriptionError(input) {
  const category = prohibitedText(input);
  if (category) return topics[category];
  const clean = normalize(input);
  const words = fold(clean).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (hasInsult(words)) return 'Уберите нецензурные слова и оскорбления.';
  if (hasPhone(clean)) return 'Укажите телефон только в разделе контактов.';
  if (externalLink.test(clean)) return 'Уберите ссылки на другие сайты.';
  const prose = words.join(' ');
  if (
    agitation.test(
      prose.replace(/(?:ценовая политика|политика конфиденциальности)/gu, ' '),
    )
  )
    return 'Уберите политическую агитацию.';
  if (spam.test(prose) || /(?:^| )([а-я]{4,32})(?: \1){2,}(?: |$)/u.test(prose))
    return 'Уберите спам и повторяющиеся фразы.';
  return null;
}
