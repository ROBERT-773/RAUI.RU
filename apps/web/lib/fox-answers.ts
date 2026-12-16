import { listingCreationPath } from './publish-intent';

export type FoxRole = 'guest' | 'user' | 'agent';
export type FoxTopic =
  | 'search'
  | 'publish'
  | 'account'
  | 'listings'
  | 'register'
  | 'support'
  | 'filters'
  | 'clients';

export type PrismTopic =
  FoxTopic | 'greeting' | 'thanks' | 'clarify' | 'unknown' | 'browse';
export type FoxAnswer = {
  topic?: PrismTopic;
  text: string;
  link?: { label: string; href: string };
  choices?: FoxTopic[];
};

type FoxProvider = {
  ask(question: string, role: FoxRole): FoxAnswer;
  topic(topic: FoxTopic, role: FoxRole): FoxAnswer;
};

export const topicLabels: Record<FoxTopic, string> = {
  search: 'Где искать жильё?',
  publish: 'Как подать объявление?',
  account: 'Личный кабинет',
  listings: 'Мои объявления',
  register: 'Регистрация',
  support: 'Поддержка',
  filters: 'Фильтры',
  clients: 'Клиенты',
};

function withSupport(text: string): FoxAnswer {
  return {
    text,
    link: { label: 'Написать в поддержку', href: '/support?write=1' },
  };
}

type Entry = {
  source: string;
  checked: string;
  questions: RegExp[];
  answer(role: FoxRole): FoxAnswer;
};

const checked = '2026-12-16';
const knowledge: Record<FoxTopic, Entry> = {
  search: {
    source: 'components/home-property-search.tsx',
    checked,
    questions: [
      /^(?:найти )?поиск(?: недвижимости)?$|^к поиску$/,
      /^(?:ищу|искать|найти|купить|снять|арендовать|подобрать|посмотреть) (?:недвижимость|квартиру|жилье|дом|комнату|участок|объявлени[ея])(?: посуточно)?$/,
    ],
    answer: () => ({
      text: 'На главной выберите «Купить», «Снять» или «Посуточно». Введите район. Чтобы задать цену, нажмите «Фильтры».',
      link: { label: 'К поиску', href: '/search' },
      choices: ['filters'],
    }),
  },
  filters: {
    source: 'components/home-property-search.tsx',
    checked,
    questions: [
      /^(?:найти |настроить |поиск и )?фильтры?(?: поиска| на главной)?$/,
      /^(?:задать|выбрать|указать|настроить) (?:цену|район|число комнат|количество комнат)$/,
    ],
    answer: () => ({
      text: 'Нажмите «Открыть фильтры». Для квартиры можно выбрать цену и число комнат.',
      link: { label: 'Открыть фильтры', href: '/search?filters=1' },
    }),
  },
  publish: {
    source: 'components/site-header-tools.tsx',
    checked,
    questions: [
      /^(?:разместить|подать|создать|опубликовать|добавить|выложить) (?:новое |свое )?объявление$/,
      /^(?:разместить|подача объявления|размещение объявления)$/,
      /^(?:продать|сдать) (?:недвижимость|квартиру|жилье|дом|комнату|участок)(?: посуточно)?$/,
    ],
    answer: (role) =>
      role === 'guest'
        ? {
            text: 'Уже есть аккаунт? Нажмите «Войти и продолжить». Если вы здесь впервые, выберите «Регистрация».',
            link: {
              label: 'Войти и продолжить',
              href: '/account?action=publish',
            },
            choices: ['register'],
          }
        : {
            text: 'Нажмите «К размещению». Затем выберите «Создать объявление» или «Продолжить черновик».',
            link: { label: 'К размещению', href: listingCreationPath },
            choices: ['listings'],
          },
  },
  account: {
    source: 'components/site-header-tools.tsx',
    checked,
    questions: [
      /^(?:(?:войти|вход|зайти|найти) (?:в )?)?(?:личный )?кабинет(?: агента)?$/,
      /^(?:войти|вход|логин|авторизоваться|авторизация|зайти)(?: в аккаунт)?$/,
    ],
    answer: (role) =>
      role === 'guest'
        ? {
            text: 'Нажмите «Войти». Если у вас ещё нет аккаунта, выберите «Регистрация».',
            link: { label: 'Войти', href: '/account' },
            choices: ['register'],
          }
        : {
            text: 'Нажмите «Перейти в кабинет» под этим сообщением.',
            link: { label: 'Перейти в кабинет', href: '/account' },
            choices: role === 'agent' ? ['listings', 'clients'] : ['search'],
          },
  },
  listings: {
    source: 'components/partner-desk.tsx',
    checked,
    questions: [
      /^(?:найти |посмотреть |показать )?(?:мои объявления|мое объявление|свои объявления|свое объявление|(?:мои )?черновики?(?: объявлений| объявления)?)$/,
      /^к (?:моим )?объявлениям$/,
    ],
    answer: (role) =>
      role === 'guest'
        ? {
            text: 'Войдите в аккаунт, с которого размещали объявление, и откройте «Мои объявления».',
            link: { label: 'Войти', href: '/account' },
          }
        : {
            text:
              role === 'agent'
                ? 'В кабинете на телефоне нажмите «Объекты». На компьютере откройте «Мои объявления».'
                : 'Откройте «Мои объявления» в кабинете, с которого размещали объявление.',
            link: { label: 'Мои объявления', href: '/account/listings' },
            choices: ['publish'],
          },
  },
  register: {
    source: 'app/account/page.tsx',
    checked,
    questions: [
      /^(?:войти (?:и|или) )?(?:регистрация|зарегистрироваться|(?:пройти |найти )?регистрацию|создать аккаунт)$/,
    ],
    answer: (role) =>
      role === 'guest'
        ? {
            text: 'Нажмите «Зарегистрироваться» под этим сообщением. Уже есть аккаунт? Выберите «Личный кабинет».',
            link: {
              label: 'Зарегистрироваться',
              href: '/account?action=register',
            },
            choices: ['account'],
          }
        : {
            text: 'Вы уже вошли. Статус регистрации можно проверить в кабинете.',
            link: { label: 'Перейти в кабинет', href: '/account' },
          },
  },
  clients: {
    source: 'components/partner-desk.tsx',
    checked,
    questions: [
      /^(?:найти |посмотреть )?(?:мои |моих )?(?:клиенты|клиентов)$|^к клиентам$/,
    ],
    answer: (role) =>
      role === 'agent'
        ? {
            text: 'В кабинете на телефоне нажмите «Клиенты». На компьютере откройте «Мои клиенты».',
            link: { label: 'Мои клиенты', href: '/account?section=clients' },
          }
        : {
            text:
              role === 'guest'
                ? 'Чтобы открыть «Клиенты», войдите в кабинет агента или агентства.'
                : 'Раздел «Клиенты» доступен после одобрения регистрации агента или агентства.',
            link: {
              label: role === 'guest' ? 'Войти' : 'Перейти в кабинет',
              href: '/account',
            },
          },
  },
  support: {
    source: 'app/support/page.tsx',
    checked,
    questions: [
      /^(?:найти |написать (?:в )?|связаться с |обратиться в |позвать |контакты )?(?:служб(?:а|у|ой|ы) |тех|техническ(?:ую|ой|ая) )?поддержк(?:а|и|е|у|ой)$/,
      /^(?:помощь|служба помощи|отправить обращение|связаться с вами|написать вам)$/,
    ],
    answer: () =>
      withSupport(
        'Нажмите «Написать в поддержку». В форме «Напишите нам» опишите вопрос и нажмите «Отправить обращение».',
      ),
  },
};

function normalize(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u200B-\u200F\uFEFF]/g, '');
}

// Apply before displaying the user's message as well as before matching a topic.
export function isSensitiveQuestion(question: string) {
  const value = normalize(question);
  return (
    /@|парол|password|passcode|(?:^|[^\p{L}])(?:код|пин|смс|otp|pin|sms)/u.test(
      value,
    ) || value.replace(/\P{N}/gu, '').length >= 4
  );
}

const topics = Object.keys(knowledge) as FoxTopic[];

export const localFox: FoxProvider = {
  topic: (topic, role) => ({ ...knowledge[topic].answer(role), topic }),
  ask(question, role) {
    if (isSensitiveQuestion(question)) {
      return withSupport(
        'Не отправляйте в чат пароли, коды и личные контакты. С вопросами о доступе поможет поддержка.',
      );
    }

    // Only match complete navigation requests. A keyword alone in an unrelated
    // question must not turn into a confident answer about the wrong action.
    const request = normalize(question)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/ призма$/, '')
      .replace(
        /^(?:(?:призма|привет|здравствуйте|добрый день|пожалуйста|подскажи|подскажите|где|как|куда|тут|здесь|мне|я|хочу|могу|можно|открыть|перейти|в|мой|кнопка|находится|находятся) )+/,
        '',
      )
      .replace(/ пожалуйста$/, '');
    if (
      /^(?:призма|привет|здравствуй(?:те)?|добрый день|кто (?:ты|вы)|(?:тебя|вас) зовут|что (?:ты )?умеешь|что (?:вы )?умеете)$/.test(
        request,
      )
    ) {
      return role === 'agent'
        ? {
            topic: 'greeting',
            text: 'Здравствуйте! Я Призма, гид по РАУИ. Какой раздел открыть — объявления или клиенты?',
            choices: ['listings', 'clients'],
          }
        : {
            topic: 'greeting',
            text: 'Здравствуйте! Я Призма, гид по РАУИ. Подскажу, где поиск, фильтры и форма подачи объявления.',
            choices: ['search', 'publish'],
          };
    }
    if (/^(?:спасибо(?: большое)?|благодарю|до свидания|пока)$/.test(request)) {
      return {
        topic: 'thanks',
        text: 'Если понадоблюсь, нажмите «Помощь». Удачи!',
      };
    }
    if (
      /^(?:объявлени[ея]|найти (?:объявление )?или (?:подать|разместить) (?:свое|объявление))$/.test(
        request,
      )
    ) {
      return {
        topic: 'clarify',
        text: 'Куда перейти — к поиску или к подаче объявления?',
        choices: ['search', 'publish'],
      };
    }
    const match = topics.find((topic) =>
      knowledge[topic].questions.some((pattern) => pattern.test(request)),
    );
    return match
      ? localFox.topic(match, role)
      : withSupport(
          'Пока не знаю ответа. Нажмите «Написать в поддержку», чтобы задать вопрос специалисту.',
        );
  },
};
