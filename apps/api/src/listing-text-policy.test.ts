import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  listingTextIssues,
  listingTextPriceIssues,
} from './modules/trust/listing-text-policy';

const apartment = {
  title: 'Квартира рядом с парком',
  categoryCode: 'apartment',
  attributes: { rooms: 2, area: 48.9, kitchen_area: 8, floor: 2, floors: 6 },
  price: 14_300_000,
};

test('allows factual property prose and contextual safety statements', () => {
  for (const description of [
    'Подходит семьям с детьми. Национальность и вероисповедание не имеют значения.',
    'Рядом Херсонская улица, страховая и магазин. Сухой подвал и тихий двор.',
    'Территория охраняется, хранение оружия запрещено. Арендаторов просим соблюдать тишину.',
    'Угрозы и оскорбления недопустимы. Обсуждение просмотра в чате объявления.',
    'Если вам угрожают, сообщите в службу поддержки. Объект под охраной.',
    'Не поджигайте мусор у дома, во дворе расположена детская площадка.',
    'Продаётся коммерческое помещение рядом с магазином оружия.',
    'Мы не предлагаем купить оружие. Объект под охраной.',
    'Ограничения по национальности отсутствуют. Можно общаться на русском языке.',
    'Кадастровый номер 50:42:0010610:806, 800 м до метро. Цена 8 000 000 ₽ за соседний объект.',
    'Общая площадь 48,9 м², кухня 8 кв. м. Две комнаты, 2 этаж из 6.',
    'Площадь около 50 м². Рядом есть офисы площадью 60 м². Вся инфраструктура рядом.',
    'Общая площадь 49 м² по округлению. Квартира рядом с парком.',
    'На 1 этаже находится магазин. Квартира на 2 этаже.',
    'Подойдёт русскоязычным, документы оформляются на двух языках.',
    'Рядом офисы, башня MAX и магазин. Пишите в чат объявления.',
    'Подскажем по ипотеке и документам. Пишите в чат объявления, договоримся о просмотре.',
  ]) {
    assert.deepEqual(
      listingTextIssues({ ...apartment, description }),
      [],
      description,
    );
  }
});

test('flags contact details and gives guidance without echoing private text', () => {
  const phone = '+7 (999) 123-45-67';
  const url = 'https://example.test/secret-token';
  const result = listingTextIssues({
    ...apartment,
    description: `Смотрите фото по ссылке ${url}, звоните ${phone}.`,
  });
  assert.deepEqual(
    new Set(result.map((issue) => issue.code)),
    new Set(['phone', 'external_contact']),
  );
  assert.ok(
    result.every(
      (issue) =>
        issue.section === 'description' && issue.field === 'description',
    ),
  );
  assert.doesNotMatch(JSON.stringify(result), /secret-token|123-45-67/);
  assert.equal(
    listingTextIssues({
      ...apartment,
      description: 'Пишите в Telegram: @agent_name.',
    })[0]?.code,
    'external_contact',
  );
  assert.equal(
    listingTextIssues({
      ...apartment,
      description: 'Все вопросы по телефону (495) 123-45-67.',
    })[0]?.code,
    'phone',
  );
  assert.equal(
    listingTextIssues({
      ...apartment,
      description: 'Связь с собственником 89991234567.',
    })[0]?.code,
    'phone',
  );
  for (const description of [
    'Телеграм: ra_ui_agent.',
    'Пишите в MAX, найду объект.',
  ]) {
    assert.equal(
      listingTextIssues({ ...apartment, description })[0]?.code,
      'external_contact',
      description,
    );
  }
});

test('identifies the exact text field and a safe range without returning its content', () => {
  const phone = '89991234567';
  const title = 'Квартира, ' + phone;
  assert.deepEqual(
    listingTextIssues({
      ...apartment,
      title,
      description: 'Рядом парк и школа.',
    }),
    [
      {
        section: 'description',
        field: 'title',
        code: 'phone',
        reason: 'Перенесите номер телефона в раздел «Контакты».',
        range: { start: title.indexOf(phone), end: title.length },
      },
    ],
  );
  const [issue] = listingTextIssues({
    ...apartment,
    title: 'Квартира  ' + phone,
    description: 'Рядом парк и школа.',
  });
  assert.equal(issue?.field, 'title');
  assert.equal(issue?.range, undefined);
  assert.doesNotMatch(JSON.stringify(issue), new RegExp(phone));
});

test('flags clear profanity, insults, outside promotion and restrictive rental terms', () => {
  for (const [description, expected] of [
    ['Если вам дорого, вы идиот.', 'abusive_language'],
    ['Ебаный ремонт, зато вид красивый.', 'abusive_language'],
    ['Подписывайтесь на наш канал и получите промокод.', 'unrelated_promo'],
    ['Сдаём только славянам.', 'discriminatory_condition'],
    ['Мусульманам не сдаём.', 'discriminatory_condition'],
    [
      'Сдается только людям христианского вероисповедания.',
      'discriminatory_condition',
    ],
  ] as const) {
    assert.equal(
      listingTextIssues({ ...apartment, description })[0]?.code,
      expected,
      description,
    );
  }
});

test('flags explicit harmful solicitation when the surrounding words establish the offer', () => {
  for (const description of [
    'Продаём оружие.',
    'Предлагаем купить наркотики.',
    'Призываем к насилию.',
    'Присоединяйтесь к террористической организации.',
    'Предлагаем интимные услуги.',
    'Предлагаю интим услуги.',
    'Поджигайте квартиры, присоединяйтесь к акции.',
  ]) {
    assert.equal(
      listingTextIssues({ ...apartment, description })[0]?.code,
      'prohibited_offer',
      description,
    );
  }
  assert.deepEqual(
    listingTextIssues({
      ...apartment,
      description: 'Мы не продаём оружие. Объект под охраной.',
    }),
    [],
  );
});

test('flags a direct threat to the person reading the listing', () => {
  const issues = listingTextIssues({
    ...apartment,
    description: 'Мы вас убьём, если не заплатите.',
  });
  assert.equal(issues[0]?.code, 'threat');
});

test('compares precise facts against the corresponding known characteristic', () => {
  for (const description of [
    'Общая площадь 55,2 м². Квартира рядом с парком.',
    'Кухня 12 квадратных метров. Спокойный двор.',
    'Квартира на 3-м этаже из 6.',
    'Квартира, 3/6 этаж.',
    'Квартира, 2/9 этаж.',
    '3-комнатная квартира рядом со школой.',
    'Цена 13,7 млн руб. Собственник один.',
    'Цена 13,7 млн. Собственник один.',
  ]) {
    assert.equal(
      listingTextIssues({ ...apartment, description })[0]?.code,
      'fact_mismatch',
      description,
    );
  }
  for (const description of [
    'Общая площадь 48,90 м². Кухня 8 м2.',
    '2-комнатная квартира на 2-м этаже из 6. Цена 14,3 млн ₽.',
    'Квартира, 2/6 этаж.',
    'Цена обсуждается. Возможен торг до 14 млн.',
    'Площадь от 45 м². Квартира в хорошем состоянии.',
  ]) {
    assert.deepEqual(
      listingTextIssues({ ...apartment, description }),
      [],
      description,
    );
  }
  const plot = {
    title: 'Земельный участок',
    categoryCode: 'land',
    attributes: { area: 600 },
  };
  assert.deepEqual(
    listingTextIssues({ ...plot, description: 'Площадь участка 6 соток.' }),
    [],
  );
  assert.equal(
    listingTextIssues({ ...plot, description: 'Площадь участка 7 соток.' })[0]
      ?.code,
    'fact_mismatch',
  );
  assert.deepEqual(
    listingTextIssues({
      title: 'Земельный участок',
      description: 'Площадь участка 7 соток.',
    }),
    [],
  );
});

test('quick price checks a whole-object amount and allows per-unit figures', () => {
  for (const description of [
    'Цена 300 000 руб./м². Торг уместен.',
    'Цена 300 000 руб. за квадратный метр.',
    'Цена 300 000 ₽ за кв. м.',
    'Цена 300 000 руб. в месяц.',
  ]) {
    assert.deepEqual(
      listingTextPriceIssues({ ...apartment, description }),
      [],
      description,
    );
  }
  const changed = listingTextPriceIssues({
    ...apartment,
    title: 'Квартира, цена 14,3 млн ₽.',
    description: 'Рядом общественный транспорт.',
    price: 12_500_000,
  });
  assert.equal(changed[0]?.field, 'title');
  assert.equal(changed[0]?.code, 'fact_mismatch');
});
