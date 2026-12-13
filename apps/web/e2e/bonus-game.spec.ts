import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { openCabinetPersonalMenu } from './cabinet-menu';
import { continueWithIdentifier, readFixturePassword } from './sign-in';

const gamePath = '/account/bonus-game';
const loginPath = '/account?action=bonus-game';
const gameApi = '/api/v1/account/bonus-game';

async function signIn(page: Page, email: string) {
  await continueWithIdentifier(page, email);
  await page.getByLabel('Пароль', { exact: true }).fill(readFixturePassword());
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
}

async function currentProfile(page: Page) {
  const response = await page.request.get('/api/v1/auth/me');
  expect(response.status()).toBe(200);
  const profile: { id: string; display_name: string } = await response.json();
  expect(profile.display_name).toBeTruthy();
  return profile;
}

test('bonus game follows the cabinet session and keeps daily rewards per profile', async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(45_000);
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);

  const guest = await page.request.get(gamePath, { maxRedirects: 0 });
  if (guest.status() === 307) {
    const redirect = new URL(guest.headers().location ?? '', guest.url());
    expect(redirect.pathname + redirect.search).toBe(loginPath);
  } else {
    // Next can begin streaming the layout before rendering the route redirect.
    expect(guest.status()).toBe(200);
  }
  expect((await page.request.get(gameApi)).status()).toBe(401);

  await page.goto(gamePath);
  await expect(page).toHaveURL(/\/account\?action=bonus-game$/);
  await expect(
    page.getByRole('button', { name: 'Закрыл сделку!' }),
  ).toHaveCount(0);
  await signIn(page, `agency-${testInfo.project.name}@e2e.test`);
  await expect(page).toHaveURL(/\/account\/bonus-game$/);
  const agency = await currentProfile(page);
  await expect(
    page.getByRole('heading', {
      name: `Привет, ${agency.display_name}!`,
      exact: true,
    }),
  ).toBeVisible();

  await page.goto('/account');
  const banner = page.getByRole('link', {
    name: 'Крутить колесо',
    exact: true,
  });
  await expect(banner).toHaveAttribute('href', gamePath);
  await banner.click();
  await expect(page).toHaveURL(/\/account\/bonus-game$/);

  const checkIn = page.getByRole('button', {
    name: 'Закрыл сделку!',
    exact: true,
  });
  const checkedIn = page.getByText('+50 бонусов сегодня', { exact: true });
  await checkIn.click();
  await expect(checkedIn).toBeVisible();
  await page.reload();
  await expect(checkedIn).toBeVisible();
  await expect(checkIn).toHaveCount(0);

  // Carry the login cookie to a clean browser context, without browser storage.
  const secondDevice = await browser.newContext({
    storageState: { cookies: await page.context().cookies(), origins: [] },
  });
  try {
    await secondDevice.addInitScript((userId) => {
      const forged = JSON.stringify({
        version: 1,
        balance: 999_999,
        tokens: 999,
      });
      localStorage.setItem('raui.bonus-game-preview', forged);
      localStorage.setItem(`raui.bonus-game:${userId}`, forged);
    }, agency.id);
    const remotePage = await secondDevice.newPage();
    await remotePage.goto(new URL(gamePath, page.url()).href);
    await expect(
      remotePage.getByText('+50 бонусов сегодня', { exact: true }),
    ).toBeVisible();
    await expect(
      remotePage.getByRole('button', { name: 'Закрыл сделку!', exact: true }),
    ).toHaveCount(0);
    const restoredGame = await remotePage.request.get(gameApi);
    expect(restoredGame.status()).toBe(200);
    expect(await restoredGame.json()).toMatchObject({ bonuses: 750 });
  } finally {
    await secondDevice.close();
  }

  await page.goto('/account');
  const menu = await openCabinetPersonalMenu(page);
  await menu.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect
    .poll(async () => (await page.request.get('/api/v1/auth/me')).status())
    .toBe(401);
  await page.goto(gamePath);
  await signIn(page, `agent-${testInfo.project.name}@e2e.test`);
  await expect(page).toHaveURL(/\/account\/bonus-game$/);
  const agent = await currentProfile(page);
  expect(agent.id).not.toBe(agency.id);
  await expect(
    page.getByRole('heading', {
      name: `Привет, ${agent.display_name}!`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(checkIn).toBeVisible();
  await expect(checkedIn).toHaveCount(0);

  const startingGame = await page.request.get(gameApi);
  expect(startingGame.status()).toBe(200);
  expect(await startingGame.json()).toMatchObject({ bonuses: 700 });

  const csrf = await page.request.get('/api/v1/auth/csrf');
  expect(csrf.status()).toBe(200);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const checkInRequest = () =>
    page.request.post(gameApi, {
      headers: {
        Origin: new URL(page.url()).origin,
        'X-CSRF-Token': csrfToken,
      },
      data: { action: 'check-in', mood: 'deal' },
    });
  const concurrentCheckIns = await Promise.all([
    checkInRequest(),
    checkInRequest(),
  ]);
  for (const result of concurrentCheckIns) {
    expect(result.status()).toBe(200);
    expect(await result.json()).toMatchObject({ bonuses: 750 });
  }
  const retriedCheckIn = await checkInRequest();
  expect(retriedCheckIn.status()).toBe(200);
  expect(await retriedCheckIn.json()).toMatchObject({ bonuses: 750 });
  await page.reload();
  await expect(checkedIn).toBeVisible();
});
