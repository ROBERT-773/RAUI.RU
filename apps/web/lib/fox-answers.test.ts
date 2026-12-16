import { expect, test } from 'vitest';
import {
  isSensitiveQuestion,
  localFox,
  topicLabels,
  type FoxTopic,
} from './fox-answers';

test('the guide explains navigation and refers unsupported requests to support', () => {
  for (const role of ['guest', 'user', 'agent'] as const) {
    const greeting = localFox.ask('Что вы умеете?', role);
    expect(greeting.text).toContain('гид по РАУИ');
    for (const text of [
      'Включи голос',
      'Распознай речь',
      'Заполни объявление за меня',
      'Подбери варианты',
      'Напомни утром',
      'Брифинг',
      'Подключи LLM',
      'Отредактируй базу знаний',
    ]) {
      const reply = localFox.ask(text, role);
      expect(reply.link?.href).toBe('/support?write=1');
      expect(reply.text).toContain('Пока не знаю ответа');
    }
  }
});

test.each([
  ['Где поиск?', 'search'],
  ['Призма, подскажите, как мне найти квартиру?', 'search'],
  ['ПРИЗМА, где фильтры?', 'filters'],
  ['Как связаться с поддержкой, Призма?', 'support'],
  ['Хочу снять жильё посуточно.', 'search'],
  ['Как настроить фильтры?', 'filters'],
  ['Где находятся фильтры на главной?', 'filters'],
  ['Где кнопка «Фильтры»?', 'filters'],
  ['Как задать цену?', 'filters'],
  ['Как мне подать объявление?', 'publish'],
  ['Хочу сдать квартиру', 'publish'],
  ['Как войти в личный кабинет?', 'account'],
  ['Где я могу найти свои объявления?', 'listings'],
  ['К объявлениям', 'listings'],
  ['Где мои черновики?', 'listings'],
  ['Как зарегистрироваться?', 'register'],
  ['Как открыть регистрацию?', 'register'],
  ['Как связаться с поддержкой?', 'support'],
  ['Где служба поддержки?', 'support'],
  ['Как написать в техподдержку?', 'support'],
  ['Контакты технической поддержки', 'support'],
  ['Где мои клиенты?', 'clients'],
  ['К клиентам', 'clients'],
] as const)('recognises a home page request "%s"', (question, topic) => {
  expect(localFox.ask(question, 'agent')).toEqual(
    localFox.topic(topic, 'agent'),
  );
});

test('all quick reply labels are recognised as text and all follow-ups stay local', () => {
  for (const role of ['guest', 'user', 'agent'] as const) {
    for (const topic of Object.keys(topicLabels) as FoxTopic[]) {
      const answer = localFox.topic(topic, role);
      expect(localFox.ask(topicLabels[topic].toUpperCase(), role)).toEqual(
        answer,
      );
      expect(answer.link?.href).toMatch(/^\/(search|account|support)(\/|\?|$)/);
      expect(answer.text.trim()).not.toBe('');
      for (const next of answer.choices ?? []) {
        expect(topicLabels[next]).toBeTruthy();
        if (role !== 'agent') expect(next).not.toBe('clients');
      }
    }
  }
});

test('search and filters offer distinct routes, the guest can always reach support', () => {
  expect(localFox.topic('search', 'guest').link).toEqual({
    label: 'К поиску',
    href: '/search',
  });
  expect(localFox.topic('filters', 'guest').link?.href).toBe(
    '/search?filters=1',
  );
  expect(localFox.topic('support', 'guest').link?.href).toBe(
    '/support?write=1',
  );
});

test('instructions refer to the actions visible directly below the reply', () => {
  for (const [topic, role] of [
    ['register', 'guest'],
    ['publish', 'guest'],
    ['account', 'guest'],
    ['publish', 'agent'],
    ['support', 'guest'],
    ['filters', 'user'],
  ] as const) {
    const reply = localFox.topic(topic, role);
    expect(reply.link).toBeDefined();
    expect(reply.text).toContain('«' + reply.link?.label + '»');
    if (role === 'guest' && topic !== 'support') {
      for (const next of reply.choices ?? []) {
        expect(reply.text).toContain('«' + topicLabels[next] + '»');
      }
    }
  }
});

test('routes respect authentication and keep the standard publication flow', () => {
  expect(localFox.topic('publish', 'guest')).toMatchObject({
    link: { href: '/account?action=publish' },
    choices: ['register'],
  });
  expect(localFox.topic('register', 'guest').link?.href).toBe(
    '/account?action=register',
  );
  expect(localFox.topic('listings', 'guest').link?.href).toBe('/account');
  for (const role of ['user', 'agent'] as const) {
    expect(localFox.topic('publish', role).link?.href).toBe(
      '/account/listings/new',
    );
    expect(localFox.topic('listings', role).link?.href).toBe(
      '/account/listings',
    );
    expect(localFox.topic('register', role).link?.href).toBe('/account');
  }
  expect(localFox.topic('clients', 'agent').link?.href).toBe(
    '/account?section=clients',
  );
  expect(localFox.topic('clients', 'guest').link?.href).toBe('/account');
  expect(localFox.topic('clients', 'user').link?.href).toBe('/account');
});

test('a vague listing request asks for clarification instead of choosing a path', () => {
  expect(localFox.ask('Объявление', 'guest')).toMatchObject({
    choices: ['search', 'publish'],
  });
});

test('a friendly exchange stays in chat and offers actions for the current role', () => {
  expect(localFox.ask('Привет, Призма!', 'guest').choices).toEqual([
    'search',
    'publish',
  ]);
  expect(localFox.ask('Кто ты?', 'agent').choices).toEqual([
    'listings',
    'clients',
  ]);
  expect(localFox.ask('Призма, спасибо!', 'user').text).toContain('«Помощь»');
  expect(localFox.ask('Здравствуйте! Где поиск?', 'guest')).toEqual(
    localFox.topic('search', 'guest'),
  );
});

test.each(['Призма', 'Призма, кто вы?', 'Как вас зовут?', 'Что вы умеете?'])(
  'introduces the digital assistant for "%s"',
  (question) => {
    for (const role of ['guest', 'user', 'agent'] as const) {
      expect(localFox.ask(question, role).text).toContain(
        'Я Призма, гид по РАУИ',
      );
    }
  },
);

test.each([
  'Какая погода на Марсе?',
  'Сколько стоит разместить объявление?',
  'Как удалить объявление?',
  'Почему отклонили мои объявления?',
  'Что такое фильтры для воды?',
  'Где продлить регистрацию?',
  'https://example.test/поддержка',
])('does not guess or forward the unknown question "%s"', (question) => {
  const answer = localFox.ask(question, 'guest');
  expect(answer.text).toContain('не знаю ответа');
  expect(answer.link).toEqual({
    label: 'Написать в поддержку',
    href: '/support?write=1',
  });
  expect(JSON.stringify(answer)).not.toContain(question);
});

test.each([
  'Пароль: private',
  'Мой код из СМС',
  'Призма, мой код из СМС',
  'пин-код abc',
  'OTP: xyz',
  '１２３４',
  '1 2 3 4 5 6',
  'Ко\u200bд ABC',
  'Связаться с поддержкой +7 (000) 000-00-00',
  'Кабинет test@example.test',
])(
  'flags private input before topic matching and never echoes it (%#)',
  (question) => {
    expect(isSensitiveQuestion(question)).toBe(true);
    const answer = localFox.ask(question, 'user');
    expect(answer.text).toContain('Не отправляйте');
    expect(answer.link?.href).toBe('/support?write=1');
    expect(JSON.stringify(answer)).not.toContain(question);
  },
);
