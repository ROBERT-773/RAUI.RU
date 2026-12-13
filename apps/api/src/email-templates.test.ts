import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  renderListingEmail,
  renderRauiEmail,
} from './modules/professional/email-templates';

const base = {
  siteOrigin: 'https://staging.raui.ru',
  listingId: '12345678-1234-1234-1234-123456789abc',
  title: '<script>alert("x")</script>',
};

test('the common email layout gives a saved search one action and internal links', () => {
  const message = {
    siteOrigin: base.siteOrigin,
    heading: 'Новые объявления по вашему поиску',
    title: 'Квартиры & комнаты',
    paragraphs: ['Две комнаты, рядом метро.'],
    action: { label: 'Посмотреть объявления', path: '/search?deal=sale' },
    secondary: { label: 'Настроить письма', path: '/account?tab=saved' },
    items: [{ label: 'Квартира <45 м²>', path: '/listings/' + base.listingId }],
  };
  const email = renderRauiEmail(message);
  assert.match(email.html, /width=device-width/);
  assert.match(email.html, /Квартиры &amp; комнаты/);
  assert.match(email.html, /Квартира &lt;45 м²&gt;/);
  assert.match(email.text, /https:\/\/staging\.raui\.ru\/account\?tab=saved/);
  assert.throws(() =>
    renderRauiEmail({
      ...message,
      action: { ...message.action, path: '//example.net/' },
    }),
  );
  assert.throws(() =>
    renderRauiEmail({ ...message, heading: 'Новый поиск\r\nBcc: example' }),
  );
});
test('subscription emails escape HTML and provide both text and trusted links', () => {
  const email = renderListingEmail({ ...base, event: { kind: 'subscribed' } });
  assert.ok(email.html.includes('&lt;script&gt;'));
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.text.includes(base.title));
  assert.ok(email.html.includes('https://staging.raui.ru/account'));
  assert.ok(!email.subject.includes(base.title));
});
test('a saved-search card pairs its public photo with a direct listing action', () => {
  const photo = '/api/v1/media/87654321-4321-4321-4321-cba987654321/small';
  const path = '/listings/' + base.listingId;
  const item = {
    label: 'Квартира <45 м²>',
    path,
    imagePath: photo,
    actionLabel: 'Посмотреть подробнее',
  };
  const message = {
    siteOrigin: base.siteOrigin,
    heading: 'Новые объявления по вашему поиску',
    paragraphs: [],
    items: [item],
  };
  const email = renderRauiEmail(message);
  assert.ok(email.html.includes(`src="${base.siteOrigin}${photo}"`));
  assert.ok(email.html.includes(`href="${base.siteOrigin}${path}"`));
  assert.match(email.html, />Посмотреть подробнее<\/a>/);
  assert.ok(
    email.text.includes(`Посмотреть подробнее: ${base.siteOrigin}${path}`),
  );
  assert.match(email.html, />RAUI<span[^>]*>\.RU<\/span>/);
  assert.doesNotMatch(email.html, /Открыть поиск/);
  for (const imagePath of ['//example.net/photo.webp', '/api/v1/account']) {
    const changed = { ...item, imagePath };
    assert.throws(() => renderRauiEmail({ ...message, items: [changed] }));
  }
});
test('price emails require an actual decrease and exact positive minor units', () => {
  const email = renderListingEmail({
    ...base,
    event: { kind: 'price_drop', previousPriceMinor: 20000, priceMinor: 15000 },
  });
  assert.match(email.text, /200/);
  assert.match(email.text, /150/);
  for (const priceMinor of [
    20000,
    25000,
    -1,
    0,
    1.1,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    assert.throws(() =>
      renderListingEmail({
        ...base,
        event: { kind: 'price_drop', previousPriceMinor: 20000, priceMinor },
      }),
    );
});
test('unavailable listing emails do not link to inaccessible listing pages', () => {
  const email = renderListingEmail({
    ...base,
    event: { kind: 'availability', available: false },
  });
  assert.ok(!email.html.includes('/listings/'));
  assert.match(email.text, /сейчас недоступно/);
});
test('email renderer rejects injected titles, identifiers and unsafe origins', () => {
  for (const siteOrigin of [
    'http://staging.raui.ru',
    'https://user:pass@staging.raui.ru',
    'https://staging.raui.ru/?x=1',
  ])
    assert.throws(() =>
      renderListingEmail({
        ...base,
        siteOrigin,
        event: { kind: 'subscribed' },
      }),
    );
  assert.throws(() =>
    renderListingEmail({
      ...base,
      title: 'Title\r\nBcc: attacker',
      event: { kind: 'subscribed' },
    }),
  );
  assert.throws(() =>
    renderListingEmail({
      ...base,
      listingId: '../account',
      event: { kind: 'subscribed' },
    }),
  );
});
test('large safe price-drop values preserve exact cents in both email formats', () => {
  const email = renderListingEmail({
    ...base,
    event: {
      kind: 'price_drop',
      previousPriceMinor: 9007199254740991,
      priceMinor: 9007199254740987,
    },
  });
  assert.ok(email.text.replace(/\s/g, ' ').includes('90 071 992 547 409,87 ₽'));
  assert.ok(email.html.replace(/\s/g, ' ').includes('90 071 992 547 409,87 ₽'));
});
