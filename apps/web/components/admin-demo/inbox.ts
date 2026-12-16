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
