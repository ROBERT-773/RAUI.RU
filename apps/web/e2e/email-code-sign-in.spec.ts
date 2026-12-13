import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  checkSignupDocuments,
  createScenarioPassword,
  openSignInOptions,
  readFixturePassword,
} from './sign-in';

test.skip(
  process.env.E2E_EMAIL_CODE !== 'true',
  'requires the isolated email mailbox',
);
test.use({
  ignoreHTTPSErrors: true,
  trace: 'off',
  screenshot: 'off',
  video: 'off',
});
test.beforeEach(() => {
  // Independent users share the same loopback IP in the disposable browser database.
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
});
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed())
    await page.goto('about:blank');
});

async function openEmailSignIn(page: Page) {
  const origin = new URL(process.env.E2E_BASE_URL!);
  expect([origin.protocol, origin.hostname]).toEqual(['https:', '127.0.0.1']);
  const sms = await page.request.get('/api/v1/auth/phone-sign-in/capabilities');
  expect(sms.ok()).toBe(true);
  expect((await sms.json()).available).toBe(false);
  await page.goto('/');
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Войти в кабинет', exact: true })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Вход или регистрация', exact: true }),
  ).toBeVisible();
}

async function enterEmailCode(
  page: Page,
  address: string,
  options: {
    existingOnly?: boolean;
    registerAs?: 'agent' | 'buyer' | 'owner';
  } = {},
) {
  const email = page.getByLabel(
    options.existingOnly ? 'Email' : 'Email или ID',
    {
      exact: true,
    },
  );
  await expect(email).toBeVisible();
  await expect(page.getByLabel('Пароль', { exact: true })).toHaveCount(0);
  if (await email.isEditable()) await email.fill(address);
  else await expect(email).toHaveValue(address);
  const role = page.getByRole('combobox', { name: 'Кто вы?' });
  await expect(role).toHaveCount(0);
  const path = '/api/v1/auth/email-sign-in';
  const sent = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === path && r.request().method() === 'POST',
  );
  await page
    .getByRole('button', {
      name: options.existingOnly ? 'Получить код' : 'Продолжить',
      exact: true,
    })
    .click();
  expect((await sent).status()).toBe(201);
  const dialog = page.getByRole('dialog', { name: 'Подтверждение почты' });
  await expect(
    dialog.getByLabel('Код подтверждения', { exact: true }),
  ).toBeFocused();
  const directory = process.env.LOCAL_PRIVATE_DIR;
  if (!directory) throw new Error('Private test inbox not available');
  const mailbox = join(
    directory,
    'email-code-' + createHash('sha256').update(address).digest('hex'),
  );
  const code = await readFile(mailbox, 'utf8');
  await unlink(mailbox);
  const confirmation = () =>
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === path + '/confirm' &&
        r.request().method() === 'POST',
    );
  const verification = confirmation();
  await page.keyboard.insertText(code);
  let confirmed = await verification;
  if (options.registerAs) {
    expect(confirmed.status()).toBe(428);
    const checkbox = page.getByRole('checkbox', {
      name: /Я принимаю Пользовательское соглашение/,
    });
    await expect(checkbox).not.toBeChecked();
    await checkSignupDocuments(page);
    await page.getByLabel('Имя', { exact: true }).fill('Анна');
    await expect(role).toHaveValue('');
    await role.selectOption(options.registerAs);
    const registered = confirmation();
    await page.getByRole('button', { name: 'Создать аккаунт' }).click();
    confirmed = await registered;
  }
  expect(confirmed.status()).toBe(201);
  expect(confirmed.request().postDataJSON().existingOnly === true).toBe(
    options.existingOnly === true,
  );
  expect(confirmed.request().postDataJSON().registrationRole).toBe(
    options.registerAs,
  );
  await expect(dialog).toBeHidden();
}

for (const [prefix, heading, expectedRole] of [
  ['agent', 'Кабинет риелтора', 'agent'],
  ['code-agent', 'Кабинет риелтора', 'agent'],
  ['code-buyer', 'Кабинет покупателя', 'buyer'],
  ['code-owner', 'Кабинет собственника', 'owner'],
] as const) {
  const scenario = prefix === 'agent' ? 'existing account' : 'new signup';
  test(`email code opens the ${expectedRole} cabinet when SMS is unavailable (${scenario})`, async ({
    page,
  }, info) => {
    const address = prefix + '-' + info.project.name + '@e2e.test';
    await openEmailSignIn(page);
    await enterEmailCode(page, address, {
      ...(prefix !== 'agent' && { registerAs: expectedRole }),
    });
    const cabinet = page.getByRole('heading', { name: heading, level: 1 });
    await expect(cabinet).toBeFocused();
    const session = await page.request.get('/api/v1/auth/me');
    expect(session.status()).toBe(200);
    const user = await session.json();
    expect(user.email === address).toBe(true);
    expect(user.role).toBe(expectedRole);
    expect(typeof user.email_verified_at).toBe('string');
    expect(user.registration_approval_state).toBe(
      prefix === 'agent' ? 'approved' : 'pending',
    );
    if (prefix !== 'agent') expect(user.phone_verified_at).toBeNull();
    if (prefix === 'code-buyer') {
      await page
        .getByRole('button', { name: 'Установить или сменить пароль' })
        .click();
      await setCabinetPassword(page);
      const updated = await (await page.request.get('/api/v1/auth/me')).json();
      expect(updated.id).toBe(user.id);
      expect(updated.passwordChangeMode).toBe('current-password');
    }
  });
}

async function setCabinetPassword(page: Page) {
  const password = createScenarioPassword();
  await expect(page.getByLabel('Текущий пароль', { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel('Новый пароль', { exact: true }).fill(password);
  await page
    .getByLabel('Повторите новый пароль', { exact: true })
    .fill(password);
  await page
    .getByRole('button', { name: 'Сохранить пароль', exact: true })
    .click();
  await expect(
    page.getByText('Пароль сохранён.', { exact: true }),
  ).toBeVisible();
  return password;
}

async function signInByPassword(page: Page, address: string, password: string) {
  await page.getByLabel('Email или ID', { exact: true }).fill(address);
  await openSignInOptions(page);
  await page
    .getByRole('button', { name: 'Войти с паролем', exact: true })
    .click();
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
}

test('an existing agent requests a fresh code from their profile and chooses a new password', async ({
  page,
}, info) => {
  const address = 'code-change-' + info.project.name + '@e2e.test';
  await openEmailSignIn(page);
  await signInByPassword(page, address, readFixturePassword());
  await page
    .getByRole('button', { name: 'Профиль и подтверждение контактов' })
    .click();
  const original = await (await page.request.get('/api/v1/auth/me')).json();
  await page
    .getByRole('button', { name: 'Установить или сменить пароль' })
    .click();
  await expect(
    page.getByLabel('Текущий пароль', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Получить код на почту' }).click();
  await enterEmailCode(page, address, { existingOnly: true });
  const password = await setCabinetPassword(page);
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await openEmailSignIn(page);
  await signInByPassword(page, address, password);
  await expect(
    page.getByRole('heading', { name: 'Кабинет риелтора', level: 1 }),
  ).toBeVisible();
  expect((await (await page.request.get('/api/v1/auth/me')).json()).id).toBe(
    original.id,
  );
});

test('forgotten password confirms the email code, saves a password and opens the existing agent cabinet', async ({
  page,
}, info) => {
  const address = 'code-recovery-' + info.project.name + '@e2e.test';
  const cabinet = page.getByRole('heading', {
    name: 'Кабинет риелтора',
    level: 1,
  });
  async function passwordSignIn() {
    await signInByPassword(page, address, readFixturePassword());
    await expect(cabinet).toBeVisible();
    const response = await page.request.get('/api/v1/auth/me');
    expect(response.status()).toBe(200);
    const user = await response.json();
    expect(user.role).toBe('agent');
    expect(typeof user.id).toBe('string');
    expect(user.public_id).toMatch(/^[1-9][0-9]*$/);
    return { id: user.id as string, publicId: user.public_id as string };
  }
  async function signOut() {
    const loggedOut = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/v1/auth/logout' &&
        r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    expect((await loggedOut).ok()).toBe(true);
    await expect(cabinet).toBeHidden();
  }
  await openEmailSignIn(page);
  const original = await passwordSignIn();
  await signOut();
  const reset = '/api/v1/auth/password-reset/code';
  const challengeId = randomUUID();
  const proof = randomBytes(32).toString('base64url');
  let browserKey = '';
  await page.route('**' + reset, async (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    const submitted = request.postDataJSON();
    expect(submitted).toMatchObject({ channel: 'email', destination: address });
    expect(submitted.browserKey).toMatch(/^[\w-]{43}$/);
    browserKey = submitted.browserKey;
    await route.fulfill({
      status: 201,
      json: {
        challengeId,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
        resendAfter: new Date(Date.now() + 60_000).toISOString(),
      },
    });
  });
  await page.route('**' + reset + '/verify', async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      challengeId,
      browserKey,
      code: '753951',
    });
    await route.fulfill({ status: 201, json: { resetToken: proof } });
  });
  await page.route('**' + reset + '/confirm', async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      resetToken: proof,
      browserKey,
      password: readFixturePassword(),
    });
    await route.fulfill({ status: 201, json: { ok: true } });
  });
  await openEmailSignIn(page);
  await openSignInOptions(page);
  await page.getByRole('link', { name: 'Забыли пароль?', exact: true }).click();
  await expect(page).toHaveURL(/\/account\/forgot-password$/);
  const emailMethod = page.getByRole('button', { name: 'Код на почту' });
  if (await emailMethod.isVisible()) await emailMethod.click();
  await page.getByLabel('Email', { exact: true }).fill(address);
  await page.getByRole('button', { name: 'Получить код', exact: true }).click();
  const code = page.getByRole('dialog', { name: 'Подтверждение почты' });
  await code.getByLabel('Код подтверждения', { exact: true }).fill('753951');
  await expect(
    page.getByRole('heading', { name: 'Задайте новый пароль' }),
  ).toBeVisible();
  await page
    .getByLabel('Новый пароль', { exact: true })
    .fill(readFixturePassword());
  await page
    .getByLabel('Повторите пароль', { exact: true })
    .fill(readFixturePassword());
  await page
    .getByRole('button', { name: 'Сохранить пароль', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Пароль обновлён' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Войти с новым паролем' }).click();
  await expect(cabinet).toBeHidden();
  await openEmailSignIn(page);
  expect(await passwordSignIn()).toEqual(original);
  await expect(cabinet).toBeVisible();
  await page.reload();
  await expect(cabinet).toBeVisible();
  const recovered = await page.request.get('/api/v1/auth/me');
  expect(recovered.status()).toBe(200);
  expect(await recovered.json()).toMatchObject({
    id: original.id,
    public_id: original.publicId,
    role: 'agent',
  });
  await expect(
    page.getByText('ID: ' + original.publicId, { exact: true }),
  ).toBeVisible();
});

test('an explicitly requested email link reaches the anonymous reset endpoint when mail is configured', async ({
  page,
}) => {
  await page.goto('/account/forgot-password?mode=password');
  await page.getByLabel('Email', { exact: true }).fill('unknown@e2e.test');
  const request = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === '/api/v1/auth/password-reset' &&
      r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Отправить ссылку' }).click();
  expect((await request).status()).toBe(201);
  await expect(page.getByRole('status')).toContainText(
    'Если аккаунт с этим email существует',
  );
});
