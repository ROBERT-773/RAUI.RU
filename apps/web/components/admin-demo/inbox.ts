export type Thread = {
  id: string;
  listingId?: string;
  name: string;
  role: string;
  topic: string;
  messages: { from: 'user' | 'admin'; text: string; time: string }[];
  unread: boolean;
  closed: boolean;
};

export type Macro = { id: string; title: string; text: string };

export function isUnread(thread: Thread): boolean {
  return thread.unread && !thread.closed;
}

export function countUnread(threads: readonly Thread[]): number {
  return threads.filter(isUnread).length;
}

export const threads: Thread[] = [
  {
    id: '1058',
    name: 'Мария Соколова',
    role: 'Риелтор',
    topic: 'Почему объявление на модерации?',
    unread: false,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Добрый день! Утром я обновила фотографии квартиры. Теперь её нет в поиске.',
        time: '10:32',
      },
      {
        from: 'admin',
        text: 'Мария, здравствуйте! Подскажите, пожалуйста, номер объявления.',
        time: '10:34',
      },
      {
        from: 'user',
        text: '№ 42816. Объявление всё ещё на проверке. Нужно что-то исправить?',
        time: '10:36',
      },
    ],
  },
  {
    id: '1057',
    name: 'Алексей Орлов',
    role: 'Покупатель',
    topic: 'Расчёт ипотеки',
    unread: true,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Доброе утро! Смотрю квартиру за 12 млн ₽.',
        time: '10:27',
      },
      {
        from: 'user',
        text: 'Как рассчитать платёж по ипотеке при взносе 3 млн ₽?',
        time: '10:28',
      },
    ],
  },
  {
    id: '1056',
    name: 'Ирина Белова',
    role: 'Собственник',
    topic: 'Фотографии квартиры',
    unread: true,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Почему не загружается фото гостиной? В зеркале видно моё отражение.',
        time: '10:15',
      },
    ],
  },
  {
    id: '1055',
    name: 'Дмитрий Волков',
    role: 'Риелтор',
    topic: 'Подписка PRO',
    unread: true,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Добрый день! Где посмотреть, до какого числа действует PRO?',
        time: '09:57',
      },
    ],
  },
  {
    id: '1054',
    name: 'Анна Крылова',
    role: 'Агентство',
    topic: 'Платёж за продвижение',
    unread: true,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Оплатили продвижение, но платёж пока не появился в кабинете. Что прислать для проверки?',
        time: '09:44',
      },
    ],
  },
  {
    id: '1053',
    name: 'Михаил Лебедев',
    role: 'Покупатель',
    topic: 'Вход в кабинет',
    unread: false,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Не приходит код для входа. Можете помочь?',
        time: '09:26',
      },
    ],
  },
  {
    id: '1052',
    name: 'Ольга Морозова',
    role: 'Риелтор',
    topic: 'Изменение цены',
    unread: false,
    closed: false,
    messages: [
      {
        from: 'user',
        text: 'Как изменить цену квартиры в уже опубликованном объявлении?',
        time: '09:12',
      },
    ],
  },
  {
    id: '1051',
    name: 'Павел Власов',
    role: 'Собственник',
    topic: 'Поиск черновика',
    unread: false,
    closed: true,
    messages: [
      {
        from: 'user',
        text: 'Подскажите, где найти вчерашний черновик?',
        time: '08:53',
      },
      {
        from: 'admin',
        text: 'Павел, откройте «Мои объявления» и выберите статус «Черновик».',
        time: '08:55',
      },
      { from: 'user', text: 'Нашёл, спасибо!', time: '08:57' },
    ],
  },
];

export const macros: Macro[] = [
  {
    id: 'moderation',
    title: 'Как проходит модерация',
    text: 'Объявление проходит проверку. Пока ничего менять не нужно. Если понадобятся правки, вы увидите причину в разделе «Мои объявления». #rules',
  },
  {
    id: 'mortgage',
    title: 'Ипотечный калькулятор',
    text: 'Здравствуйте! Чтобы узнать примерный ежемесячный платёж, укажите стоимость квартиры, первоначальный взнос, срок и ставку. #calculator',
  },
  {
    id: 'photos',
    title: 'Требования к фото',
    text: 'Пожалуйста, загрузите фотографии объекта без людей. Проверьте, чтобы в зеркалах и окнах не было видно отражений людей. #rules',
  },
  {
    id: 'pro',
    title: 'Подписка PRO',
    text: 'Здравствуйте! Уточните, пожалуйста, для какого профиля оформлена подписка PRO. Я проверю срок её действия.',
  },
  {
    id: 'payment',
    title: 'Проверка платежа',
    text: 'Пришлите, пожалуйста, дату, сумму и номер платежа из чека. Данные карты и коды из СМС присылать не нужно.',
  },
  {
    id: 'access',
    title: 'Проблемы со входом',
    text: 'Пожалуйста, проверьте, верно ли указан номер телефона или почта. Уточните, куда должен прийти код. Сам код никому не сообщайте.',
  },
  {
    id: 'listing',
    title: 'Правки в объявлении',
    text: 'Откройте раздел «Мои объявления», найдите объект и нажмите «Редактировать». Внесите изменения и сохраните их.',
  },
];

// Match the last incoming message only. Edited macros keep their original IDs.
const patterns: [string, RegExp][] = [
  ['mortgage', /ипотек|ипотечн|первоначальн[а-я]* взнос|калькулятор/],
  [
    'moderation',
    /модерац|модератор|на проверк|идет проверка|проверя[ею]тся|отклон[еия]/,
  ],
  ['photos', /фото|сним[ок]|картинк|изображени/],
  ['payment', /платеж|оплат|списал|списани|возврат/],
  ['pro', /подписк|(?:^|[^а-яa-z])pro(?:$|[^а-яa-z])/],
  ['access', /вход|войти|парол|не приходит код|код подтверждени/],
  ['listing', /редактир|изменить|поменять|исправить/],
];

function lastQuestion(thread: Thread) {
  return [...thread.messages].reverse().find((m) => m.from === 'user')?.text;
}

export function formatMacro(macro: Macro, thread: Thread): string {
  const { text } = macro;
  if (
    !['moderation', 'photos', 'listing'].includes(macro.id) ||
    text.includes('№')
  )
    return text;

  // Only an explicit listing reference in the latest question is safe to quote.
  const question = lastQuestion(thread)?.trim();
  if (!question || question.split('№').length !== 2) return text;
  const reference =
    question.match(
      /(?:^|\s)объявлени(?:е|я|ю|и|ем)\s*№\s*([1-9]\d{0,11})(?=$|[\s.,!?])/iu,
    ) ??
    question.match(/^№\s*([1-9]\d{0,11})[.,]?\s+объявление(?=$|[\s.,!?])/iu);
  if (!reference) return text;
  const label = 'Объявление №' + reference[1];
  return text.startsWith('Объявление ')
    ? text.replace(/^Объявление/, label)
    : label + '. ' + text;
}

export function suggestMacro(
  thread: Thread,
  options: Macro[],
): Macro | undefined {
  if (thread.closed) return;
  const incoming = lastQuestion(thread);
  if (!incoming) return;
  const text = incoming.toLowerCase().replaceAll('ё', 'е');
  const match = patterns.find(([, pattern]) => pattern.test(text));
  if (match) return options.find((option) => option.id === match[0]);
}

export function answer(thread: Thread, text: string, time: string): Thread {
  const message = text.trim();
  if (thread.closed || !message) return thread;
  return {
    ...thread,
    unread: false,
    messages: [...thread.messages, { from: 'admin', text: message, time }],
  };
}
