import { continueWithIdentifier } from './sign-in';
import { test, expect, type Page, type Response } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  SearchDefinition,
  SearchMapResult,
  SearchPage,
} from '@raui/types/product';

const password = 'E2E-only-password-42!';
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
async function login(
  page: Page,
  email: string,
  heading = 'Кабинет собственника',
) {
  await page.goto('/account');
  await continueWithIdentifier(page, email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: heading, exact: true }),
  ).toBeVisible();
}
test.beforeEach(() => {
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
});

test('pending owner verifies onboarding boundaries and staff rejection revokes existing sessions', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(60000);
  const namespace = randomUUID();
  const email = `onboarding-${namespace}@e2e.test`;
  const name = `Новый собственник ${info.project.name} ${namespace}`;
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
    await page
      .getByRole('checkbox', { name: /Принимаю Пользовательское соглашение/ })
      .check();
    const registration = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/register'),
    );
    await page
      .getByRole('button', { name: 'Создать и войти', exact: true })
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
      page.getByText(`ID: ${account.public_id}`, { exact: true }),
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
    const profile = page.getByRole('region', {
      name: 'Профиль и подтверждение контактов',
    });
    await expect(
      profile.getByText('Ожидает одобрения сотрудника', { exact: true }),
    ).toBeVisible();
    await expect(
      profile.getByText('Роль: Собственник', { exact: true }),
    ).toBeVisible();
    await profile
      .getByLabel('Номер телефона', { exact: true })
      .fill('+79990000000');
    const phoneRequest = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/verification/phone'),
    );
    await profile
      .getByRole('region', { name: 'Подтверждение телефона', exact: true })
      .getByRole('button', {
        name: 'Отправить код',
        exact: true,
      })
      .click();
    expect((await phoneRequest).status()).toBe(201);
    await expect(profile.getByRole('status')).toContainText('Запрос принят');
    // No token or local delivery spool is read: neither contact is verified by this test.
    await login(secondOwner, email);
    await expect(
      secondOwner.getByText(/^Регистрация на проверке\. Свои объявления/),
    ).toBeVisible();
    await login(staff, 'admin@e2e.test', 'Мой аккаунт');
    await staff.goto('/admin/registration-approvals');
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
    await expect(staff.locator('main').getByRole('status')).toContainText(
      'Решение сохранено.',
    );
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
    const logout = secondOwner.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/logout'),
    );
    await secondOwner.getByText('Личное и настройки', { exact: true }).click();
    await secondOwner
      .getByRole('button', { name: 'Выйти', exact: true })
      .click();
    expect((await logout).status()).toBe(401);
    await expect(
      secondOwner.getByRole('dialog', {
        name: 'Вход или регистрация',
        exact: true,
      }),
    ).toBeVisible();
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
  test.setTimeout(90000);
  page.setDefaultTimeout(10000);
  const namespace = randomUUID();
  const email = `approved-${namespace}@e2e.test`;
  const name = `Новый собственник ${namespace}`;
  const title = `Первый черновик ${namespace}`;
  const searchDefinition = {
    category: 'secondary',
    dealType: 'sale',
    regionCode: 'moscow',
    q: title,
  } satisfies SearchDefinition;
  const staffContext = await browser.newContext();
  const visitorContext = await browser.newContext();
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
    await page
      .getByRole('checkbox', { name: /Принимаю Пользовательское соглашение/ })
      .check();
    const registration = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/register'),
    );
    await page
      .getByRole('button', { name: 'Создать и войти', exact: true })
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
    const phoneInput = page.getByLabel('Номер телефона', { exact: true });
    await expect(phoneInput).toBeEnabled();
    await expect(phoneInput).toHaveValue('+7');
    await phoneInput.fill('8 ' + phone.slice(2));
    const phoneRequest = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/verification/phone'),
    );
    await page
      .getByRole('region', { name: 'Подтверждение телефона', exact: true })
      .getByRole('button', {
        name: 'Отправить код',
        exact: true,
      })
      .click();
    expect((await phoneRequest).status()).toBe(201);
    const phoneConfirmation = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/auth/verification/phone/confirm'),
    );
    await page
      .getByLabel('Код из сообщения')
      .fill(await confirmationToken(phone, 'phone'));
    await page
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
    await login(staff, 'admin@e2e.test', 'Мой аккаунт');
    await staff.goto('/admin/registration-approvals');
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
    await expect(staff.locator('main').getByRole('status')).toContainText(
      'Решение сохранено.',
    );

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
      name: /^(Указать адрес|К характеристикам|К цене и условиям)$/,
    });
    await next.click();
    await form
      .getByRole('combobox', { name: 'Регион', exact: true })
      .selectOption('moscow');
    await form
      .getByLabel('Адрес', { exact: true })
      .fill('Москва, Тверская улица, 17');
    await form.getByLabel('Населённый пункт', { exact: true }).fill('Москва');
    await form.getByText('Ввести координаты вручную', { exact: true }).click();
    await form.getByLabel('Долгота', { exact: true }).fill('37.62');
    await form.getByLabel('Широта', { exact: true }).fill('55.76');
    await next.click();
    await form.getByLabel('Площадь, м² *', { exact: true }).fill('48');
    await form.getByLabel(/Площадь кухни, м²/).fill('9');
    const reveal = await form
      .locator('input[name="title"]')
      .evaluateHandle((input) => {
        const group = input.closest('fieldset');
        if (!group?.hidden) throw new Error('Offer fields should be hidden');
        return {
          focused: new Promise<boolean>((resolve) => {
            const observer = new MutationObserver(() => {
              if (group.hidden) return;
              observer.disconnect();
              const heading = group
                .closest('form')
                ?.querySelector('h1[tabindex="-1"]');
              resolve(
                heading?.textContent === 'Цена и условия' &&
                  document.activeElement === heading,
              );
            });
            observer.observe(group, {
              attributes: true,
              attributeFilter: ['hidden'],
            });
          }),
        };
      });
    await next.click();
    expect(await reveal.evaluate((probe) => probe.focused)).toBe(true);
    await reveal.dispose();
    const price = '11000000';
    const titleInput = form.getByLabel('Заголовок', { exact: true });
    const priceInput = form.getByLabel('Цена, ₽', { exact: true });
    // Wait for this edit to reach the server before continuing; saving disables the button.
    const [persisted] = await Promise.all([
      page.waitForResponse((response) => {
        const request = response.request();
        if (
          request.method() !== 'PUT' ||
          !new URL(response.url()).pathname.startsWith(
            '/api/v1/account/listing-drafts/',
          )
        )
          return false;
        const draft = request.postDataJSON()?.form;
        return (
          draft?.step === 3 && draft.title === title && draft.price === price
        );
      }),
      (async () => {
        await titleInput.fill(title);
        await titleInput.press('Tab');
        await expect(titleInput).toHaveValue(title);
        await priceInput.pressSequentially(price);
        await priceInput.press('Tab');
        await expect(priceInput).toHaveValue(price);
      })(),
    ]);
    expect(persisted.status(), await persisted.text()).toBe(200);
    const persistedDraft = (await persisted.json()) as {
      id: string;
      form: unknown;
    };
    expect(persistedDraft.form).toMatchObject({ step: 3, title, price });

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
      title,
      price: Number(price),
      formDraft: { id: persistedDraft.id },
      property: {
        category: searchDefinition.category,
        address: { regionCode: searchDefinition.regionCode },
      },
    });
    const { id } = (await saved.json()) as { id: string };
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/account/listings/new' &&
        url.searchParams.get('listing') === id,
    );
    await expect(
      page.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    await page.goto('/account/listings');
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(
      page.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    expect(
      (await page.request.get('/api/v1/listings/' + id + '/public')).status(),
    ).toBe(404);

    const visitor = await visitorContext.newPage();
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);
    const listing = page.locator('article.panel').filter({
      has: page.getByRole('heading', { name: title, exact: true }),
    });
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
      await expect(
        listing.getByText(`Загружено фотографий: ${number} из 21.`),
      ).toBeVisible();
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
      .getByLabel('Описание', { exact: true })
      .fill('Тестовое объявление для проверки публикации после регистрации.');
    const descriptionSaved = page.waitForResponse((response) =>
      endpoint(response, 'PATCH', '/api/v1/listings/' + id),
    );
    await listing
      .getByRole('button', { name: 'Сохранить изменения', exact: true })
      .click();
    expect((await descriptionSaved).status()).toBe(200);
    await listing
      .getByRole('button', { name: 'Обновить состояние', exact: true })
      .click();
    await listing
      .getByRole('button', { name: 'Перейти к предпросмотру', exact: true })
      .click();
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
      listing.getByText('Статус: На модерации', { exact: true }),
    ).toBeVisible();
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);

    await staff.goto('/admin/moderation');
    await staff
      .getByRole('button', {
        name: new RegExp('Открыть проверку ' + id + ', версия'),
      })
      .click();
    await expect(
      staff.getByRole('img', { name: 'Фотография объекта для проверки' }),
    ).toHaveCount(5);
    const rejectionReason = 'Уточните описание квартиры.';
    const correctedDescription =
      'Квартира с отдельной кухней и окнами во двор.';
    await staff
      .getByLabel('Причина решения', { exact: true })
      .fill(rejectionReason);
    await staff.getByRole('button', { name: 'Отклонить', exact: true }).click();
    await staff
      .getByRole('button', { name: 'Подтвердить решение', exact: true })
      .click();
    await expect(staff.locator('main').getByRole('status')).toContainText(
      'Решение сохранено',
    );
    expect((await visitor.request.get('/listings/' + id)).status()).toBe(404);

    await page.reload();
    await page.getByRole('button', { name: title, exact: true }).click();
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
    await listing
      .getByRole('button', { name: 'Перейти к предпросмотру', exact: true })
      .click();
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
      listing.getByText('Статус: На модерации', { exact: true }),
    ).toBeVisible();

    await staff.reload();
    await staff
      .getByRole('button', {
        name: new RegExp('Открыть проверку ' + id + ', версия'),
      })
      .click();
    await expect(
      staff.getByText(correctedDescription, { exact: true }),
    ).toBeVisible();
    await staff
      .getByLabel('Причина решения', { exact: true })
      .fill('Фото и объявление проверены.');
    await staff.getByRole('button', { name: 'Одобрить', exact: true }).click();
    await staff
      .getByRole('button', { name: 'Подтвердить решение', exact: true })
      .click();
    await expect(staff.locator('main').getByRole('status')).toContainText(
      'Решение сохранено',
    );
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

    await page.reload();
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(
      listing.getByText('Статус: Опубликовано', { exact: true }),
    ).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await listing.getByRole('button', { name: 'В архив', exact: true }).click();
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
  } finally {
    await staffContext.close();
    await visitorContext.close();
  }
});
