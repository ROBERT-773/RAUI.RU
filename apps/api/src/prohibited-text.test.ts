import assert from 'node:assert/strict';
import test from 'node:test';
import { UnprocessableEntityException } from '@nestjs/common';
import { descriptionError } from '@raui/config/listing-text';
import { requireListingText } from './modules/trust/listing-text';
import { evaluateRules } from './modules/trust/rules';
import {
  prohibitedText,
  type ProhibitedCategory,
} from './modules/trust/prohibited-text';

test('policy returns a single category for a prohibited listing', () => {
  const fixtures: Record<ProhibitedCategory, string[]> = {
    extremism: ['Терроризм', 'Экстремистские лозунги', 'Призыв к насилию'],
    weapons: ['Травмат', 'ствол', 'ПАТРОНЫ', 'оружие'],
    drugs: [
      'закладки',
      'соль',
      'Спайс',
      'наркотики',
      'С\u200bП\u0301АЙС',
      'сп.a-й_с',
      'С О Л Ь',
    ],
    adult_services: [
      'досуг',
      'индивидуалка',
      'эскорт',
      'массаж с продолжением',
      'интим-услуги',
    ],
    gambling: [
      'онлайн-казино',
      'букмекерская контора',
      'ставки на спорт',
      'https://casino123.example/test',
      'www.казино777.рф',
      'https://fast-sportsbook.example',
      'КА3ИН0',
      'к@зино',
      'казииино',
    ],
    pyramid: [
      'Финансовая пирамида',
      'Удвоим ваш вклад',
      'https://fastprofit777.example/offer',
    ],
  };
  for (const [category, words] of Object.entries(fixtures)) {
    for (const phrase of words) {
      assert.equal(
        prohibitedText('Описание квартиры. ' + phrase + '!'),
        category,
        phrase,
      );
    }
  }
});

test('common estate descriptions and medical treatment remain publishable', () => {
  for (const text of [
    'Тихая квартира. Удобная транспортная доступность. Комфорт и уют.',
    'Во дворе медицинская клиника, травматология и травматолог.',
    'Закладка фундамента запланирована на весну. Ствол дерева у дома.',
    'Патроны для ламп, монтажный пистолет, соль для посудомоечной машины.',
    'Зона семейного досуга, досуг детей, детский досуг, центр досуга и спорта.',
    'Медицинская клиника. Массаж с продолжением курса лечения.',
    'Дом в Соль-Илецке, консоль и антресоль. Сохраните в закладки.',
    'ЖК «Пирамида». Ипотечные ставки банков. Инвестиции в жилье.',
    'Продажа 2-комнатной квартиры, 55,2 м². 2026 г. https://bank.example/ipoteka',
  ])
    assert.equal(prohibitedText(text), null, text);
  assert.equal(prohibitedText('Ствол дерева. Индивидуалка.'), 'adult_services');
  assert.equal(
    prohibitedText('Медицинская клиника. Эскорт.'),
    'adult_services',
  );
});

test('a configured financial partner exception covers only its exact HTTPS host', () => {
  const allowed = new Set(['hyip-bank.example']);
  assert.equal(prohibitedText('https://hyip-bank.example/credit'), 'pyramid');
  assert.equal(
    prohibitedText('https://hyip-bank.example/credit', allowed),
    null,
  );
  for (const url of [
    'https://hyip-bank.example.evil.example',
    'https://x.hyip-bank.example/',
    'http://hyip-bank.example/',
    'https://hyip-bank.example@fastprofit777.example',
    'hyip-bank.example',
  ]) {
    assert.equal(prohibitedText(url, allowed), 'pyramid');
  }
  assert.equal(
    prohibitedText('https://hyip-bank.example/casino', allowed),
    'gambling',
  );
  assert.equal(
    prohibitedText(
      'https://hyip-bank.example/credit Финансовая пирамида',
      allowed,
    ),
    'pyramid',
  );
});

test('long, noisy descriptions are checked through the end', () => {
  assert.equal(prohibitedText('к '.repeat(24000) + ' Соль'), 'drugs');
  assert.equal(prohibitedText('о'.repeat(48000)), null);
});

test('ordinary text errors match the browser and do not count as publication refusals', () => {
  const cases: [string, string[]][] = [
    [
      'Уберите нецензурные слова и оскорбления.',
      [
        'Сосед — идиот!',
        'Эти дeбилы не звонят.',
        'Бл\u200bять',
        'С у к а',
        'Долбоёб',
      ],
    ],
    [
      'Укажите телефон только в разделе контактов.',
      [
        '+7 (999) 123-45-67',
        'Звоните 8-495-000-00-00',
        'Мой телефон 555-12-34',
        'восемь девять девять девять один два три четыре пять шесть семь',
        'Пишите 9991234567',
      ],
    ],
    [
      'Уберите ссылки на другие сайты.',
      [
        'Сайт https://example.test/a',
        'сайт.рф',
        'example.ru',
        't.me/agent',
        'Пишите @agent_name',
      ],
    ],
    [
      'Уберите спам и повторяющиеся фразы.',
      [
        'Быстрый заработок!',
        'Купите! Купите! Купите!',
        'Подпишись на канал',
        'СПАМ',
      ],
    ],
    [
      'Уберите политическую агитацию.',
      ['Голосуйте за меня!', 'Политическая реклама', 'Предвыборная кампания'],
    ],
  ];
  for (const [message, samples] of cases)
    for (const sample of samples) {
      assert.equal(descriptionError(sample), message, sample);
      assert.equal(prohibitedText(sample), null);
      for (const input of [{ title: sample }, { description: sample }]) {
        assert.throws(
          () => requireListingText(input),
          (error: unknown) => {
            assert.ok(error instanceof UnprocessableEntityException);
            assert.equal(error.getStatus(), 422);
            assert.deepEqual(error.getResponse(), {
              code: 'LISTING_TEXT_INVALID',
              message,
              accountBlocked: false,
            });
            return true;
          },
        );
      }
    }
});

test('ordinary housing descriptions and unfinished drafts remain editable', () => {
  for (const sample of [
    '',
    'Кухня',
    'а'.repeat(3000),
    '📍 Москва, ул. Лобачевского, 8. Метро «Университет», 10 минут пешком. Цена 92 000 ₽ в месяц.',
    '8/10 эт., 50 м², потолки 3.2 м. Цена 8 900 000 ₽. Связь через чат.',
    'Продаётся офисное здание за 9 000 000 000 ₽.',
    'Цена апарт-отеля 84990000000 рублей с учётом НДС.',
    'Два дома, три подъезда. Удобный телефон в коридоре. Ценовая политика гибкая.',
    'Есть возможность обить стены деревом. Рядом медицинская клиника.',
    'Внесите предоплату до просмотра квартиры.',
  ]) {
    assert.equal(descriptionError(sample), null, sample);
    requireListingText({
      title: 'Двухкомнатная квартира',
      description: sample,
    });
  }
  assert.equal(
    descriptionError('Реклама онлайн-казино'),
    'Уберите рекламу азартных игр.',
  );
});

test('worker rules check stored text and preserve distinct fraud review findings', () => {
  const evaluate = (description: string) =>
    evaluateRules({ title: 'Квартира', description, price: 8_900_000 });
  assert.deepEqual(evaluate('Отличное жильё в центре города.'), []);
  assert.deepEqual(evaluate('Реклама онлайн-казино'), [
    { code: 'prohibited_content', severity: 'block', confidence: 1 },
  ]);
  assert.deepEqual(evaluate('Описание https://example.test/flat.'), [
    { code: 'invalid_listing_text', severity: 'block', confidence: 1 },
  ]);
  assert.deepEqual(evaluate('Переведите предоплату до просмотра квартиры.'), [
    {
      code: 'advance_payment_before_viewing',
      severity: 'review',
      confidence: 0.8,
    },
  ]);
});
