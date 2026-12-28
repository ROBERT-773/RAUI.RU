import { test, expect, type Page } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import VisitorStatisticsChoice from '../components/visitor-statistics-choice';
import { checkSignupDocuments, createScenarioPassword } from './sign-in';

async function capture(page: Page, name: string) {
  if (!process.env.RAUI_CAPTURE_SIGNUP) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: test.info().outputPath(name + '.png'),
    scale: 'css',
    animations: 'disabled',
  });
}
async function checkWidth(page: Page) {
  const dialog = page.getByRole('dialog').first();
  const dimensions = await dialog.evaluate((node) => ({
    overflow: node.scrollWidth - node.clientWidth,
    left: node.getBoundingClientRect().left,
    right: window.innerWidth - node.getBoundingClientRect().right,
  }));
  expect(dimensions.overflow).toBeLessThanOrEqual(1);
  expect(dimensions.left).toBeGreaterThanOrEqual(0);
  expect(dimensions.right).toBeGreaterThanOrEqual(0);
}

test('direct registration keeps all roles, errors and consent controls usable', async ({
  page,
}) => {
  test.setTimeout(80000);
  await page.goto('/account?action=register');
  const role = page.getByRole('combobox', { name: 'Кто вы?', exact: true });
  await expect(role).toBeEnabled();
  const submit = page.getByRole('button', {
    name: 'Зарегистрироваться',
    exact: true,
  });
  await expect(submit).toBeDisabled();
  const dialog = page.getByRole('dialog').first();
  const close = dialog.getByRole('button', { name: 'Закрыть', exact: true });
  const logo = dialog.getByRole('img', { name: 'РАУИ', exact: true });
  await expect(logo).toBeInViewport({ ratio: 1 });
  await expect(logo).toHaveJSProperty('complete', true);
  expect(
    await logo.evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await capture(page, 'registration');
  await checkWidth(page);
  for (const [value, help] of [
    ['buyer', /Сохраняйте/],
    ['owner', /Размещайте/],
    ['agency', /командой/],
    ['developer', /застройщика/],
    ['agent', /клиентов/],
  ] as const) {
    await role.selectOption(value);
    await expect(role).toHaveValue(value);
    await expect(role).toHaveAccessibleDescription(help);
  }
  const name = page.getByLabel('Имя', { exact: true });
  const email = page.getByLabel('Email', { exact: true });
  await name.fill('И');
  await email.focus();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.fill('Ирина');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
  const password = page.getByLabel('Пароль', { exact: true });
  await email.fill('irina@');
  await password.focus();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await capture(page, 'invalid');
  await email.fill('irina@example.test');
  await expect(email).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Показать пароль' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Скрыть пароль' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await password.fill(createScenarioPassword());
  await expect(submit).toBeDisabled();
  await expect(
    dialog.getByText(/тремя обязательными документами/),
  ).toBeVisible();
  await checkSignupDocuments(page);
  await expect(submit).toBeEnabled();
  await submit.scrollIntoViewIfNeeded();
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await checkWidth(page);
  await capture(page, 'ready');
  await expect(page.locator('input[name="processingConsent"]')).toHaveCount(0);
  await expect(dialog.getByRole('checkbox')).toHaveCount(4);
  const optionalBox = page.locator('input[name="newsletterConsent"]');
  const gap = await optionalBox.evaluate(
    (box) =>
      box.parentElement!.querySelector('span')!.getBoundingClientRect().left -
      box.getBoundingClientRect().right,
  );
  expect(gap).toBeGreaterThanOrEqual(8);
  const centerDocuments = () =>
    page
      .locator('input[name="listingRulesAccepted"]')
      .evaluate((elem) =>
        elem.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
  await centerDocuments();
  await capture(page, 'consents');
  await expect(
    page.locator('input[name="newsletterConsent"]'),
  ).not.toBeChecked();
  await expect(submit).toBeEnabled();
  await page.locator('input[name="termsAccepted"]').uncheck();
  await expect(submit).toBeDisabled();
  await optionalBox.check();
  await expect(submit).toBeDisabled();
  await optionalBox.uncheck();
  await page.locator('input[name="termsAccepted"]').check();
  await expect(submit).toBeEnabled();
  if (test.info().project.use.isMobile) {
    await page.setViewportSize({ width: 320, height: 640 });
    await centerDocuments();
    await submit.evaluate((e) =>
      e.scrollIntoView({ block: 'end', behavior: 'instant' }),
    );
    await expect(submit).toBeInViewport({ ratio: 1 });
    await checkWidth(page);
    await capture(page, 'consents-320');
  }
  await checkWidth(page);
  await close.click();
  await expect(dialog).toBeHidden();
});

test('compact public home and password recovery keep their mobile controls in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.site-post-action')).toHaveCSS(
    'background-color',
    'rgb(32, 79, 131)',
  );
  const nav = page.getByRole('navigation', { name: 'Нижняя навигация' });
  await expect(nav).toBeVisible();
  const slot = page.locator('#home-statistics-choice-slot');
  // The actual consent UI, mounted without loading analytics on a local origin.
  const top = await page
    .locator('main')
    .first()
    .evaluate((n) => n.getBoundingClientRect().top);
  const markup = renderToStaticMarkup(
    createElement(VisitorStatisticsChoice, { onChoose: () => {} }),
  );
  await slot.evaluate((node, html) => {
    node.innerHTML = html;
  }, markup);
  const panel = page.getByRole('region', { name: 'Статистика посещений' });
  await expect(panel).toBeInViewport({ ratio: 1 });
  const rect = (await panel.boundingBox())!;
  expect(rect.height).toBeLessThan(140);
  expect(rect.y + rect.height).toBeLessThanOrEqual(
    (await nav.boundingBox())!.y,
  );
  expect(
    await page
      .locator('main')
      .first()
      .evaluate((n) => n.getBoundingClientRect().top),
  ).toBeCloseTo(top, 0);
  const regionLink = page.locator('a[href="#home-geography-title"]').first();
  expect((await regionLink.boundingBox())!.y).toBeGreaterThanOrEqual(
    rect.y + rect.height,
  );
  await capture(page, 'home-320');
  await slot.evaluate((n) => n.replaceChildren());
  await capture(page, 'home-320-clear');
  const countdown = page.getByRole('region', { name: 'Новогодний счётчик' });
  if (await countdown.isVisible()) {
    await countdown.evaluate((e) =>
      e.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expect(countdown).toBeInViewport();
    await capture(page, 'holiday-320');
  }
  // The isolated runner declares the expected channels independently of the UI.
  expect(['true', 'false']).toContain(process.env.E2E_RECOVERY_LINK);
  const linkAvailable = process.env.E2E_RECOVERY_LINK === 'true';
  const channels = await page.request.get(
    '/api/v1/auth/password-reset/capabilities',
  );
  expect(channels.status()).toBe(200);
  expect(await channels.json()).toMatchObject({
    resetLinkAvailable: linkAvailable,
    recoverySmsAvailable: false,
    recoveryEmailAvailable: false,
  });
  let submissions = 0;
  await page.route(/\/api\/v1\/auth\/password-reset(?:[/?]|$)/, (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    submissions++;
    return route.abort();
  });
  await page.goto('/account/forgot-password?mode=password');
  const recovery = page.getByRole('region', {
    name: 'Восстановление пароля',
    exact: true,
  });
  await expect(recovery).toBeVisible();
  if (linkAvailable) {
    const send = recovery.getByRole('button', {
      name: 'Отправить ссылку',
      exact: true,
    });
    await expect(send).toBeDisabled();
    const email = recovery.getByRole('textbox', { name: 'Email', exact: true });
    await expect(email).toHaveAttribute('name', 'email');
    await expect(email).toBeEmpty();
    await email.fill('agent@example.test');
    await expect(send).toBeEnabled();
    await expect(send).toHaveCSS('background-color', 'rgb(32, 79, 131)');
    await expect(send).toBeInViewport({ ratio: 1 });
  } else {
    await expect(
      recovery.getByText(
        'Отправка кодов и писем для восстановления временно недоступна. Попробуйте позже.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(recovery.locator('form, input, button')).toHaveCount(0);
    const back = recovery.getByRole('link', {
      name: 'Вернуться ко входу',
      exact: true,
    });
    await expect(back).toHaveAttribute('href', '/account');
    await expect(back).toBeInViewport({ ratio: 1 });
  }
  await capture(page, 'password-320');
  expect(submissions).toBe(0);
});

test('registration tab fits dark and compact displays', async ({
  page,
}, info) => {
  test.setTimeout(60000);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/account');
  await page.getByRole('button', { name: 'Регистрация', exact: true }).click();
  const role = page.getByRole('combobox', { name: 'Кто вы?', exact: true });
  await expect(role).toBeFocused();
  await role.selectOption('agent');
  await page.getByLabel('Имя', { exact: true }).fill('Ирина');
  await role.focus();
  await capture(page, 'registration-dark');
  await checkWidth(page);
  const optional = page.getByText('Фамилия и отчество · необязательно', {
    exact: true,
  });
  await optional.click();
  await page.getByLabel('Фамилия', { exact: true }).fill('Соколова');
  await page.getByLabel('Отчество', { exact: true }).fill('Ивановна');
  await optional.click();
  await optional.click();
  await expect(page.getByLabel('Фамилия', { exact: true })).toHaveValue(
    'Соколова',
  );
  for (const width of info.project.use.isMobile ? [320, 390] : [768, 1024]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 768 });
    await checkWidth(page);
    await role.focus();
    await capture(page, 'expanded-' + width);
    await page
      .getByRole('button', { name: 'Зарегистрироваться', exact: true })
      .scrollIntoViewIfNeeded();
    await checkWidth(page);
  }
});

test('homepage signup retains the email and returns keyboard focus on close', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto('/');
  const entry = page
    .getByRole('banner')
    .getByRole('link', { name: 'Вход и регистрация', exact: true });
  await entry.click();
  const dialog = page.getByRole('dialog', {
    name: 'Вход или регистрация',
    exact: true,
  });
  const email = 'agent@example.test';
  await dialog
    .getByRole('textbox', { name: /^Email(, ID или телефон| или ID)$/ })
    .fill(email);
  await dialog
    .getByRole('button', { name: 'Регистрация', exact: true })
    .click();
  const role = dialog.getByRole('combobox', { name: 'Кто вы?', exact: true });
  await expect(role).toBeFocused();
  await expect(dialog.getByLabel('Email', { exact: true })).toHaveValue(email);
  await role.selectOption('agent');
  await checkWidth(page);
  await capture(page, 'home-signup');
  await dialog.getByLabel('Имя', { exact: true }).fill('Ирина');
  await dialog
    .getByLabel('Пароль', { exact: true })
    .fill(createScenarioPassword());
  await checkSignupDocuments(page);
  await expect(
    dialog.getByRole('button', { name: 'Зарегистрироваться', exact: true }),
  ).toBeEnabled();
  await expect(
    dialog.getByRole('button', { name: 'Закрыть', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(entry).toBeFocused();
});
