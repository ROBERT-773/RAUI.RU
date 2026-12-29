import {
  checkSignupDocuments,
  continueWithIdentifier,
  createScenarioPassword,
  readFixturePassword,
} from './sign-in';
import { openCabinetPersonalMenu } from './cabinet-menu';
import { test, expect, type Page, type Response } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nearbyMetroStations } from '../lib/nearby-metro';
import type {
  SearchDefinition,
  SearchMapResult,
  SearchPage,
} from '@raui/types/product';

function endpoint(response: Response, method: string, path: string) {
  return (
    response.request().method() === method &&
    new URL(response.url()).pathname === path
  );
}
async function expectPendingListingWriteDenied(page: Page) {
  const response = await page.request.post('/api/v1/listings', {
    headers: { Origin: new URL(page.url()).origin },
    data: {},
  });
  expect(response.status()).toBe(403);
  expect(await response.json()).toMatchObject({
    message: 'Registration approval pending',
  });
}
async function loginOwner(page: Page, email: string, password: string) {
  await page.goto('/account');
  await continueWithIdentifier(page, email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Кабинет собственника', exact: true }),
  ).toBeVisible();
}

async function openRegistrationApprovals(staff: Page) {
  await staff.goto('/admin/login');
  await staff
    .getByLabel('Электронная почта', { exact: true })
    .fill('admin@e2e.test');
  await staff.getByLabel('Пароль', { exact: true }).fill(readFixturePassword());
  const [signin] = await Promise.all([
    staff.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/staff-sign-in/password'),
    ),
    staff.getByRole('button', { name: 'Войти', exact: true }).click(),
  ]);
  expect(signin.status()).toBe(201);
  await expect(
    staff.getByRole('heading', { name: 'Обзор портала', exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await staff.goto('/admin/registration-approvals');
  await expect(
    staff.getByRole('heading', { name: 'Заявки на регистрацию', exact: true }),
  ).toBeVisible();
}

async function requestPhoneCode(page: Page, phone: string) {
  await page
    .getByRole('region', { name: 'Подтверждение телефона', exact: true })
    .getByRole('button', { name: 'Добавить номер', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Добавить номер',
    exact: true,
  });
  const input = dialog.getByLabel('Номер телефона', { exact: true });
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue('+7');
  await input.fill(phone);
  const [request] = await Promise.all([
    page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/verification/phone'),
    ),
    dialog.getByRole('button', { name: 'Отправить код', exact: true }).click(),
  ]);
  expect(request.status()).toBe(201);
  await expect(
    dialog.getByText('Запрос принят. Дождитесь сообщения.', { exact: true }),
  ).toBeVisible();
  return dialog;
}

async function moderateListing(
  staff: Page,
  listingId: string,
  title: string,
  decision: { rejectReason: string } | { correctedDescription: string },
) {
  const [queue] = await Promise.all([
    staff.waitForResponse((response) =>
      endpoint(response, 'GET', '/api/v1/admin/moderation'),
    ),
    staff.goto('/admin/moderation'),
  ]);
  expect(queue.status()).toBe(200);
  const cases = (await queue.json()) as {
    id: string;
    listing_id: string;
    title: string;
    state: string;
  }[];
  const index = cases.findIndex(
    (row) => row.listing_id === listingId && row.state === 'pending',
  );
  expect(index, 'Объявление есть в очереди').toBeGreaterThanOrEqual(0);
  const current = cases[index]!;
  expect(current.title).toBe(title);
  // The desk opens the first queued case automatically.
  if (index > 0) {
    const row = staff.locator('.rd-staff-queue button').nth(index);
    await expect(row).toContainText(title);
    await row.click();
  }
  await expect(
    staff.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible({ timeout: 15000 });
  const reject = 'rejectReason' in decision;
  let action;
  if (reject) {
    await staff
      .getByRole('button', { name: 'Все фото · 5', exact: true })
      .click();
    const album = staff.getByRole('dialog', { name: 'Фотографии объекта' });
    await expect(
      album.getByRole('button', { name: /^Открыть фото \d+$/ }).locator('img'),
    ).toHaveCount(5);
    await album.getByRole('button', { name: 'Закрыть галерею' }).click();
    await staff
      .getByRole('button', { name: 'Отклонить с причиной', exact: true })
      .click();
    action = staff
      .getByRole('group', { name: 'Причина отклонения' })
      .getByRole('button', { name: decision.rejectReason, exact: true });
  } else {
    await expect(
      staff.getByText(decision.correctedDescription, { exact: true }),
    ).toBeVisible();
    action = staff.getByRole('button', { name: 'Одобрить', exact: true });
  }
  const [response] = await Promise.all([
    staff.waitForResponse((result) =>
      endpoint(
        result,
        'POST',
        `/api/v1/admin/moderation/${current.id}/decision`,
      ),
    ),
    action.click(),
  ]);
  expect(response.status()).toBe(201);
  expect(await response.json()).toMatchObject({
    listingId,
    status: reject ? 'rejected' : 'published',
  });
  await expect(
    staff.getByRole('status').filter({
      hasText: reject ? 'Объявление отклонено' : 'Проверка завершена',
    }),
  ).toBeVisible();
}

test.beforeEach(() => {
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
});

test('pending owner verifies onboarding boundaries and staff rejection revokes existing sessions', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120000);
  const namespace = randomUUID();
  const email = `onboarding-${namespace}@e2e.test`;
  const name = `Новый собственник ${info.project.name} ${namespace}`;
  const password = createScenarioPassword();
  const staffContext = await browser.newContext();
  const secondOwnerContext = await browser.newContext();
  const staff = await staffContext.newPage();
  const secondOwner = await secondOwnerContext.newPage();
  try {
    await page.goto('/account');
    await page
      .getByRole('button', { name: 'Регистрация', exact: true })
      .click();
    const role = page.getByRole('combobox', { name: 'Кто вы?', exact: true });
    await expect(role).toBeFocused();
    await role.selectOption('owner');
    await page.getByLabel('Имя', { exact: true }).fill(name);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Пароль', { exact: true }).fill(password);
    await checkSignupDocuments(page);
    const registration = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/register'),
    );
    await page
      .getByRole('button', { name: 'Зарегистрироваться', exact: true })
      .click();
    const created = await registration;
    expect(created.status()).toBe(201);
    const account = (await created.json()) as {
      public_id: string;
      registration_approval_state: string;
    };
    expect(account.registration_approval_state).toBe('pending');
    await expect(
      page.getByRole('heading', { name: 'Кабинет собственника', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/^Регистрация на проверке\. Свои объявления/),
    ).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('link', {
        name: 'Разместить объявление',
        exact: true,
      }),
    ).toHaveCount(0);
    expect((await page.request.get('/api/v1/listings')).status()).toBe(200);
    await expectPendingListingWriteDenied(page);
    expect(
      (await page.request.get('/api/v1/account/collections/favorite')).status(),
    ).toBe(403);
    await page.goto('/account?section=contacts');
    await expect(
      page.getByText(`ID аккаунта: ${account.public_id}`, { exact: true }),
    ).toBeVisible();
    const profile = page.getByRole('region', {
      name: 'Профиль и подтверждение контактов',
    });
    await expect(
      profile.getByText('Ожидает одобрения сотрудника', { exact: true }),
    ).toBeVisible();
    await expect(
      profile.getByText('Роль: Собственник', { exact: true }),
    ).toBeVisible();
    const phoneDialog = await requestPhoneCode(page, '+79990000000');
    await phoneDialog
      .getByRole('button', { name: 'Закрыть', exact: true })
      .click();
    await expect(phoneDialog).toBeHidden();
    // No token or local delivery spool is read: neither contact is verified by this test.
    await secondOwner.clock.install();
    await loginOwner(secondOwner, email, password);
    await expect(
      secondOwner.getByText(/^Регистрация на проверке\. Свои объявления/),
    ).toBeVisible();
    // Keep the 15 s contact poll from discovering revocation before the
    // explicit logout in this session. The other two contexts use real time.
    await secondOwner.clock.pauseAt(Date.now() + 5000);
    await openRegistrationApprovals(staff);
    await staff
      .getByRole('button', {
        name: `Открыть заявку ${name} — ID ${account.public_id}`,
        exact: true,
      })
      .click();
    await expect(staff.getByText(email, { exact: true })).toBeVisible();
    await staff
      .getByLabel('Причина решения', { exact: true })
      .fill('Контакты не подтверждены; заявка отклонена сотрудником.');
    await expect(
      staff.getByRole('button', { name: 'Одобрить', exact: true }),
    ).toBeDisabled();
    await staff.getByRole('button', { name: 'Отклонить', exact: true }).click();
    const decision = staff.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        /\/api\/v1\/admin\/registration-approvals\/[^/]+\/decision$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await staff
      .getByRole('button', { name: 'Подтвердить решение', exact: true })
      .click();
    const resolved = await decision;
    expect(resolved.status()).toBe(201);
    expect(((await resolved.json()) as { state: string }).state).toBe(
      'rejected',
    );
    await expect(
      staff.getByRole('status').filter({ hasText: 'Решение сохранено.' }),
    ).toBeVisible();
    const refreshed = page.waitForResponse((response) =>
      endpoint(response, 'GET', '/api/v1/auth/me'),
    );
    await profile
      .getByRole('button', { name: 'Обновить профиль', exact: true })
      .click();
    expect((await refreshed).status()).toBe(401);
    await expect(
      page.getByRole('dialog', { name: 'Вход или регистрация', exact: true }),
    ).toBeVisible();
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
    // Another already-open onboarding session can exit after the same revocation.
    const secondOwnerMenu = await openCabinetPersonalMenu(secondOwner);
    const logout = secondOwner.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/logout'),
    );
    await secondOwnerMenu
      .getByRole('button', { name: 'Выйти', exact: true })
      .click();
    expect((await logout).status()).toBe(401);
    await expect(
      secondOwner.getByRole('dialog', {
        name: 'Вход или регистрация',
        exact: true,
      }),
    ).toBeVisible();
    await secondOwner.clock.resume();
    await continueWithIdentifier(page, email);
    await page.getByLabel('Пароль', { exact: true }).fill(password);
    const rejectedLogin = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/login'),
    );
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    expect((await rejectedLogin).status()).toBe(401);
    await expect(
      page.getByRole('heading', { name: 'Введите пароль', exact: true }),
    ).toBeVisible();
  } finally {
    await staffContext.close();
    await secondOwnerContext.close();
  }
});

test('new owner registers, saves a draft and publishes after moderation', async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(10000);
  const namespace = randomUUID();
  const email = `approved-${namespace}@e2e.test`;
  const name = `Новый собственник ${namespace}`;
  const title = `Первый черновик ${namespace.replace(/\d/g, (digit) => 'ghijklmnop'.charAt(Number(digit)))}`;
  const searchDefinition = {
    category: 'secondary',
    dealType: 'sale',
    regionCode: 'moscow',
    q: title,
  } satisfies SearchDefinition;
  const staffContext = await browser.newContext();
  const visitorContext = await browser.newContext();
  // Diagnostics for this flow only. Never retain URLs, bodies or headers.
  const info = test.info();
  let rateLimited = 0;
  const observe = (response: Response) => {
    if (response.status() === 429) rateLimited++;
    const route = new URL(response.url()).pathname.split('/');
    const service = route[3];
    const method = response.request().method();
    if (
      route[1] !== 'api' ||
      route[2] !== 'v1' ||
      !service ||
      !['auth', 'admin', 'listings', 'media', 'search'].includes(service) ||
      !['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)
    )
      return;
    const ms = Math.round(response.request().timing().responseStart);
    info.annotations.push({
      type: 'api-timing',
      description: [method, service, response.status(), ms].join(' '),
    });
  };
  const contexts = [page.context(), staffContext, visitorContext];
  for (const context of contexts) context.on('response', observe);
  try {
    await page.goto('/account');
    await page
      .getByRole('button', { name: 'Регистрация', exact: true })
      .click();
    const role = page.getByRole('combobox', { name: 'Кто вы?', exact: true });
    await expect(role).toBeFocused();
    await role.selectOption('owner');
    await page.getByLabel('Имя', { exact: true }).fill(name);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page
      .getByLabel('Пароль', { exact: true })
      .fill(createScenarioPassword());
    await checkSignupDocuments(page);
    const registration = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/register'),
    );
    await page
      .getByRole('button', { name: 'Зарегистрироваться', exact: true })
      .click();
    const created = await registration;
    expect(created.status()).toBe(201);
    const account = (await created.json()) as {
      public_id: string;
      registration_approval_state: string;
    };
    expect(account.registration_approval_state).toBe('pending');
    await expect(
      page.getByRole('heading', { name: 'Кабинет собственника', exact: true }),
    ).toBeVisible();
    await expectPendingListingWriteDenied(page);
    // RateGuard runs before the permission check, so this POST has already
    // consumed the shared loopback API budget. Its minute ends by this time.
    const firstWindowEnds = performance.now() + 60_000;

    const privateDirectory = process.env.LOCAL_PRIVATE_DIR;
    if (process.env.NODE_ENV !== 'test' || !privateDirectory)
      throw Error('Expected a private E2E delivery directory');
    const mailbox = join(privateDirectory, 'verification', 'messages.jsonl');
    async function confirmationToken(destination: string, purpose: string) {
      const deliveries = (await readFile(mailbox, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      const token = deliveries
        .reverse()
        .find(
          (item) =>
            item.destination === destination && item.purpose === purpose,
        )?.token;
      if (!token) throw Error('Expected a test verification message');
      return token as string;
    }
    const emailConfirmation = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/verification/email/confirm'),
    );
    await page.goto(
      '/account/verify-email#token=' +
        (await confirmationToken(email, 'email')),
    );
    await page
      .getByRole('button', { name: 'Подтвердить email', exact: true })
      .click();
    expect((await emailConfirmation).status()).toBe(201);
    await page.goto('/account?section=contacts');
    const phone =
      '+700000000' + String(test.info().project.name.length).padStart(2, '0');
    const phoneDialog = await requestPhoneCode(page, '8 ' + phone.slice(2));
    const phoneConfirmation = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/verification/phone/confirm'),
    );
    await phoneDialog
      .getByLabel('Код из сообщения')
      .fill(await confirmationToken(phone, 'phone'));
    await phoneDialog
      .getByRole('button', { name: 'Подтвердить телефон', exact: true })
      .click();
    expect((await phoneConfirmation).status()).toBe(201);
    await expect
      .poll(async () => {
        const result = await page.request.get('/api/v1/auth/me');
        if (!result.ok()) return false;
        const profile = await result.json();
        return Boolean(profile.email_verified_at && profile.phone_verified_at);
      })
      .toBe(true);

    const staff = await staffContext.newPage();
    await openRegistrationApprovals(staff);
    await staff
      .getByRole('button', {
        name: `Открыть заявку ${name} — ID ${account.public_id}`,
        exact: true,
      })
      .click();
    await staff
      .getByLabel('Причина решения', { exact: true })
      .fill('Контакты подтверждены в тестовом сценарии.');
    await staff.getByRole('button', { name: 'Одобрить', exact: true }).click();
    await staff
      .getByRole('button', { name: 'Подтвердить решение', exact: true })
      .click();
    await expect(
      staff.getByRole('status').filter({ hasText: 'Решение сохранено.' }),
    ).toBeVisible();

    await page.goto('/account/listings/new');
    const form = page.locator('form.listing-wizard');
    await expect(
      form.getByRole('heading', { name: 'Что хотите сделать?', exact: true }),
    ).toBeVisible();
    await form.getByRole('button', { name: 'Продать', exact: true }).click();
    await form.getByRole('button', { name: 'Квартира', exact: true }).click();
    await form
      .getByRole('button', { name: 'Вторичное жильё', exact: true })
      .click();
    const next = form.getByRole('button', {
      name: /^(Указать адрес|К характеристикам)$/,
    });
    await next.click();
    const address = 'Москва, Тверская улица, 17';
    const location = { latitude: 55.76, longitude: 37.62 };
    const tverskaya = nearbyMetroStations(
      location.latitude,
      location.longitude,
    ).find(({ name }) => name === 'Тверская');
    if (!tverskaya)
      throw new Error(
        'Тверская отсутствует среди станций рядом с тестовым адресом.',
      );
    await page.route('**/api/v1/geo/geocode?**', (route) =>
      route.fulfill({
        json: [
          {
            formatted: address,
            locality: 'Москва',
            regionCode: 'moscow',
            source: 'catalogue',
            ...location,
          },
        ],
      }),
    );
    await page.route('**/api/v1/geo/travel-time/stations', async (route) => {
      const { targets } = route.request().postDataJSON() as {
        targets: { lat: number; lon: number }[];
      };
      await route.fulfill({
        json: {
          routes: targets.map(({ lat, lon }) =>
            lat === tverskaya.lat && lon === tverskaya.lng
              ? { walkMinutes: 9, transitMinutes: 6 }
              : { walkMinutes: null, transitMinutes: null },
          ),
        },
      });
    });
    const draftAddress = form.getByLabel('Адрес', { exact: true });
    await draftAddress.fill('Тверская улица, 17');
    await form.getByRole('button', { name: address, exact: true }).click();
    await expect(draftAddress).toHaveValue(address);
    await expect(form.getByLabel('Регион', { exact: true })).toBeHidden();
    const metro = form.locator('details[data-card="Метро и МЦД"]');
    await expect(metro).toBeVisible();
    await metro.locator('summary').click();
    const station = form
      .getByRole('group', { name: 'Ближайшие станции', exact: true })
      .getByRole('list', { name: 'Варианты станций' })
      .getByRole('button', { name: /^Тверская(?:\s|$)/ });
    await expect(station).toContainText('Пешком 9 мин');
    await station.click();
    await expect(station).toHaveAttribute('aria-pressed', 'true');
    await next.click();
    await form.getByLabel('Площадь, м² *', { exact: true }).fill('48');
    const areas = form.locator('details[data-section="areas"]');
    await expect(areas).toBeVisible();
    if ((await areas.getAttribute('open')) === null)
      await areas.locator(':scope > summary').click();
    const kitchen = form.getByLabel(/Площадь кухни, м²/);
    await expect(kitchen).toBeVisible();
    await kitchen.fill('9');
    await form
      .getByRole('group', { name: 'Быстрый выбор количества комнат' })
      .getByRole('button', { name: '2', exact: true })
      .click();
    await form.locator('input[name="floor"]').fill('5');
    await form.locator('input[name="floors"]').fill('12');
    const price = '11000000';
    await expect(
      form.getByRole('heading', { name: 'Параметры квартиры' }),
    ).toBeVisible();
    await expect(form.getByLabel('Цена, ₽', { exact: true })).toBeHidden();
    const photosStep = form.getByRole('button', {
      name: 'Перейти к фотографиям',
      exact: true,
    });
    await expect(photosStep).toBeEnabled();
    const [saved] = await Promise.all([
      page.waitForResponse((response) =>
        endpoint(response, 'POST', '/api/v1/listings'),
      ),
      photosStep.click(),
    ]);
    expect(saved.status(), await saved.text()).toBe(201);
    expect(saved.request().postDataJSON()).toMatchObject({
      dealType: searchDefinition.dealType,
      formDraft: { id: expect.any(String) },
      property: {
        category: searchDefinition.category,
        address: { regionCode: searchDefinition.regionCode },
        attributes: {
          metro: 'Тверская',
          metro_walk_minutes: 9,
          metro_transit_minutes: 6,
        },
      },
    });
    expect(saved.request().postDataJSON()).not.toHaveProperty('price');
    const { id } = (await saved.json()) as { id: string };
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/account/listings/new' &&
        url.searchParams.get('listing') === id,
    );
    await expect(
      page.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    await page.goto('/account/listings?listing=' + id);
    await expect(
      page.getByRole('heading', { name: 'Черновик объявления', exact: true }),
    ).toBeVisible();
    const reopened = await page.request.get('/api/v1/listings/' + id);
    expect(reopened.status()).toBe(200);
    expect(await reopened.json()).toMatchObject({ id, status: 'draft' });
    expect(
      (await page.request.get('/api/v1/listings/' + id + '/public')).status(),
    ).toBe(404);

    const visitor = await visitorContext.newPage();
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);
    const listing = page.locator('#listing-editor');
    const photos = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 80;
      canvas.height = 40;
      const context = canvas.getContext('2d')!;
      return ['#ddeeff', '#336699', '#663399', '#33aa66', '#bb6633'].map(
        (color) => {
          context.fillStyle = color;
          context.fillRect(0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/png').split(',')[1]!;
        },
      );
    });
    const photoInput = listing.getByLabel('Добавить фотографию', {
      exact: true,
    });
    for (const [index, photo] of photos.entries()) {
      const number = index + 1;
      // The count updates before the final refresh re-enables file selection.
      await expect(photoInput).toBeEnabled();
      const [upload] = await Promise.all([
        page.waitForResponse((response) =>
          endpoint(response, 'POST', '/api/v1/media'),
        ),
        photoInput.setInputFiles({
          name: `listing-${number}.png`,
          mimeType: 'image/png',
          buffer: Buffer.from(photo, 'base64'),
        }),
      ]);
      expect(upload.status()).toBe(201);
      await expect(listing.getByText(`${number} из 21`)).toBeVisible();
    }
    await expect
      .poll(
        async () => {
          const response = await page.request.get(
            '/api/v1/media/listing/' + id,
          );
          if (!response.ok()) return false;
          const media = (await response.json()) as { state: string }[];
          return (
            media.length === 5 && media.every(({ state }) => state === 'ready')
          );
        },
        { timeout: 30000 },
      )
      .toBe(true);
    await listing
      .getByRole('textbox', { name: 'Описание', exact: true })
      .fill('Тестовое объявление для проверки публикации после регистрации.');
    await listing
      .getByRole('textbox', { name: 'Название', exact: true })
      .fill(title);
    await listing
      .getByRole('textbox', { name: 'Цена, ₽', exact: true })
      .fill(price);
    await listing
      .getByRole('combobox', { name: 'Тип продажи', exact: true })
      .selectOption('direct');
    const descriptionSaved = page.waitForResponse((response) =>
      endpoint(response, 'PATCH', '/api/v1/listings/' + id),
    );
    await listing
      .getByRole('button', { name: 'Сохранить изменения', exact: true })
      .click();
    const offerSaved = await descriptionSaved;
    expect(offerSaved.status()).toBe(200);
    expect(offerSaved.request().postDataJSON()).toMatchObject({
      title,
      price: Number(price),
    });
    // On narrow screens the draft bar replaces the editor's review button.
    // The separate "Предпросмотр" button only scrolls to the live preview.
    const review = page
      .getByRole('button', {
        name: /^(К публикации|Перейти к предпросмотру)$/,
        disabled: false,
      })
      .filter({ visible: true })
      .first();
    await review.click();
    await expect(
      page.getByRole('heading', {
        name: 'Предпросмотр объявления',
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Отправить на модерацию', exact: true })
      .click();
    await expect(
      page
        .getByText(
          'Объявление отправлено на модерацию. Оно появится после одобрения.',
          { exact: true },
        )
        .first(),
    ).toBeVisible();
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);

    const rejectionReason = 'Некорректное описание';
    const correctedDescription =
      'Квартира с отдельной кухней и окнами во двор.';
    await moderateListing(staff, id, title, { rejectReason: rejectionReason });
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);

    // Owner, moderator and guest can exceed 300 API requests together.
    // Pace the correction phase without clearing the counter or retrying a POST.
    const remaining = Math.ceil(firstWindowEnds - performance.now());
    if (remaining > 0) await delay(remaining);

    await page.goto('/account/listings?listing=' + id);
    await listing
      .locator('summary')
      .filter({ hasText: 'Статус и управление' })
      .click();
    await expect(
      listing.getByText('Статус: Отклонено', { exact: true }),
    ).toBeVisible();
    await expect(
      listing.getByText('Причина отклонения: ' + rejectionReason, {
        exact: true,
      }),
    ).toBeVisible();
    await listing
      .getByRole('textbox', { name: 'Описание', exact: true })
      .fill(correctedDescription);
    const update = page.waitForResponse((response) =>
      endpoint(response, 'PATCH', '/api/v1/listings/' + id),
    );
    await listing
      .getByRole('button', { name: 'Сохранить изменения', exact: true })
      .click();
    expect((await update).status()).toBe(200);
    await review.click();
    const correctedPreview = page.getByRole('region', {
      name: 'Сохранённые данные объявления',
      exact: true,
    });
    await expect(
      correctedPreview.getByText(correctedDescription, { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Отправить на модерацию', exact: true })
      .click();
    await expect(
      page
        .getByText(
          'Объявление отправлено на модерацию. Оно появится после одобрения.',
          { exact: true },
        )
        .first(),
    ).toBeVisible();

    await moderateListing(staff, id, title, { correctedDescription });
    expect((await visitor.goto('/listings/' + id))?.status()).toBe(200);
    await expect(
      visitor.getByRole('heading', { name: title, exact: true }),
    ).toBeVisible();
    await expect(
      visitor.getByText(correctedDescription, { exact: true }),
    ).toBeVisible();
    const search =
      '/search?' +
      new URLSearchParams({
        definition: JSON.stringify(searchDefinition),
      });
    const publicHeaders = { Origin: new URL(visitor.url()).origin };
    async function searchContainsListing() {
      const response = await visitor.request.post('/api/v1/search', {
        headers: publicHeaders,
        data: searchDefinition,
      });
      expect(response.status()).toBe(201);
      const { items } = (await response.json()) as SearchPage;
      return items.some((item) => item.id === id);
    }
    async function mapContainsListing() {
      const response = await visitor.request.post('/api/v1/search/map', {
        headers: publicHeaders,
        data: { ...searchDefinition, bounds: [37.5, 55.65, 37.75, 55.85] },
      });
      expect(response.status()).toBe(201);
      const { markers } = (await response.json()) as SearchMapResult;
      return markers.some(({ listingIds }) => listingIds.includes(id));
    }

    // The search worker refreshes the index asynchronously after moderation.
    await expect
      .poll(searchContainsListing, {
        intervals: [500, 1000, 2500, 4000],
        timeout: 20000,
      })
      .toBe(true);
    expect(await mapContainsListing()).toBe(true);

    await visitor.goto(search, { waitUntil: 'domcontentloaded' });
    const searchLink = visitor.getByRole('link', { name: title, exact: true });
    await expect(searchLink).toHaveAttribute(
      'href',
      new RegExp('^/listings/' + id + '(?:[?#]|$)'),
    );
    await expect(searchLink).toBeVisible();

    await page.goto('/account/listings');
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(
      listing.getByText('Статус: Опубликовано', { exact: true }),
    ).toBeVisible();
    await listing
      .getByRole('button', { name: 'Действия: Управление публикацией' })
      .click();
    page.once('dialog', (dialog) => dialog.accept());
    const [archived] = await Promise.all([
      page.waitForResponse((response) =>
        endpoint(response, 'POST', '/api/v1/listings/' + id + '/transitions'),
      ),
      listing
        .getByRole('button', { name: 'Перенести в архив', exact: true })
        .click(),
    ]);
    expect(archived.status()).toBe(201);
    expect(await archived.json()).toMatchObject({ id, status: 'archived' });
    await expect(
      listing.getByText('Статус: В архиве', { exact: true }),
    ).toBeVisible();
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);
    expect(await searchContainsListing()).toBe(false);
    expect(await mapContainsListing()).toBe(false);
    await visitor.reload({ waitUntil: 'domcontentloaded' });
    await expect(
      visitor.getByRole('status', { name: 'Количество объявлений' }),
    ).toBeVisible();
    await expect(searchLink).toHaveCount(0);
    expect(rateLimited).toBe(0);
  } finally {
    for (const context of contexts) context.off('response', observe);
    await staffContext.close();
    await visitorContext.close();
  }
});

for (const [role, heading] of [
  ['buyer', 'Кабинет покупателя'],
  ['owner', 'Кабинет собственника'],
  ['agent', 'Кабинет риелтора'],
  ['agency', 'Кабинет агентства'],
  ['developer', 'Кабинет застройщика'],
] as const) {
  test(`direct signup opens the ${role} workspace without optional consent`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.goto('/account?action=register');
    const form = page.getByRole('dialog').first();
    await form
      .getByRole('combobox', { name: 'Кто вы?', exact: true })
      .selectOption(role);
    await form.getByLabel('Имя', { exact: true }).fill('Ирина');
    await form
      .getByLabel('Email', { exact: true })
      .fill(`signup-${role}-${randomUUID()}@e2e.test`);
    await form
      .getByLabel('Пароль', { exact: true })
      .fill(createScenarioPassword());
    await checkSignupDocuments(page);
    const [response] = await Promise.all([
      page.waitForResponse((response) =>
        endpoint(response, 'POST', '/api/v1/auth/register'),
      ),
      form
        .getByRole('button', { name: 'Зарегистрироваться', exact: true })
        .click(),
    ]);
    expect(response.status()).toBe(201);
    const { acceptance } = response.request().postDataJSON();
    expect(acceptance).toMatchObject({
      termsAccepted: true,
      privacyAcknowledged: true,
      listingRulesAccepted: true,
    });
    expect(acceptance).not.toHaveProperty('processingConsentVersion');
    expect(acceptance).not.toHaveProperty('newsletterConsentVersion');
    await expect(
      page.getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const session = await page.request.get('/api/v1/auth/me');
    expect(session.status()).toBe(200);
    const user = await session.json();
    expect(user.role).toBe(role);
    expect(user.registration_approval_state).toBe('pending');
    await page.reload();
    await expect(
      page.getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible({ timeout: 15000 });
  });
}
