import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { continueWithIdentifier, readFixturePassword } from './sign-in';
import { invitationLink } from './invitation-mailbox';

test.beforeEach(() => {
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
});

async function login(page: Page, email: string, role: string, heading: string) {
  await page.goto('/account');
  await continueWithIdentifier(page, email);
  await page.getByLabel('Пароль', { exact: true }).fill(readFixturePassword());
  const signedIn = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/auth/login',
  );
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  const session = await signedIn;
  expect(session.status()).toBe(201);
  expect(await session.json()).toMatchObject({ user: { email, role } });
  await expect(
    page.getByRole('heading', { name: heading, exact: true }),
  ).toBeVisible();
  const profile = await page.request.get('/api/v1/auth/me');
  expect(profile.status()).toBe(200);
  expect(await profile.json()).toMatchObject({ email, role });
}

for (const agency of [true, false]) {
  test(`${agency ? 'agency invites a developer' : 'developer invites a buyer'} and access requires acceptance`, async ({
    page,
    browser,
    baseURL,
    viewport,
  }, info) => {
    test.setTimeout(90000);
    if (!baseURL) throw new Error('Invitations E2E requires a base URL');
    const other = await browser.newContext({
      baseURL,
      ...(viewport ? { viewport } : {}),
    });
    try {
      const receiver = await other.newPage();
      const heading = agency ? 'Кабинет застройщика' : 'Кабинет покупателя';
      await login(
        page,
        (agency ? 'agency-' : 'developer-') + info.project.name + '@e2e.test',
        agency ? 'agency' : 'developer',
        agency ? 'Кабинет агентства' : 'Кабинет застройщика',
      );
      await login(
        receiver,
        agency
          ? 'developer-' + info.project.name + '@e2e.test'
          : 'buyer@e2e.test',
        agency ? 'developer' : 'buyer',
        heading,
      );
      let code = '';
      if (!agency) {
        await receiver.goto('/account?section=organizations');
        await receiver
          .getByText('Мой код для приглашения в организацию', { exact: true })
          .click();
        code = await receiver
          .getByLabel('Ваш код для приглашения')
          .inputValue();
      }
      const name = `Приглашения ${info.project.name} ${randomUUID()}`;
      if (agency) {
        await page
          .getByRole('button', { name: 'Создать агентство', exact: true })
          .click();
      } else {
        await page.goto('/account?section=organizations');
      }
      const createForm = page.locator('form').filter({
        has: page.getByLabel(
          agency ? 'Название агентства' : 'Название застройщика',
        ),
      });
      await createForm
        .getByLabel(agency ? 'Название агентства' : 'Название застройщика')
        .fill(name);
      const created = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname === '/api/v1/organizations' &&
          res.request().method() === 'POST',
      );
      await createForm
        .getByRole('button', {
          name: agency ? 'Создать агентство' : 'Создать организацию',
          exact: true,
        })
        .click();
      const response = await created;
      expect(response.status()).toBe(201);
      const { id } = (await response.json()) as { id: string };
      const orgPath = '/api/v1/organizations/' + id + '/members';
      if (agency) {
        await page.goto('/account?section=team');
        const organizations = page
          .locator('#agencies')
          .getByRole('combobox', { name: /^(Агентство|Организация)/ });
        await expect(organizations).toBeVisible();
        await organizations.selectOption(id);
        const outbox = page.getByRole('region', {
          name: 'Приглашения по электронной почте',
        });
        const email = `developer-${info.project.name}@e2e.test`;
        const send = async () => {
          await outbox.getByLabel('Email сотрудника').fill(email);
          await outbox.getByLabel('Роль в организации').selectOption('admin');
          await outbox
            .getByRole('button', { name: 'Отправить приглашение' })
            .click();
          await expect(
            outbox.getByRole('button', { name: /^Отозвать/ }),
          ).toBeVisible();
          return invitationLink(email, name);
        };
        const revoked = await send();
        expect((await receiver.request.get(orgPath)).status()).toBe(403);
        await outbox.getByRole('button', { name: /^Отозвать/ }).click();
        await expect(outbox.getByText('Приглашение отозвано.')).toBeVisible();
        await receiver.goto(revoked);
        await expect(receiver.getByText(/^Ссылка недоступна/)).toBeVisible();
        const valid = await send();
        await receiver.goto(valid);
        await expect(receiver.getByText(name, { exact: true })).toBeVisible();
        await expect(receiver.getByText('Роль: Администратор')).toBeVisible();
        await receiver
          .getByRole('button', { name: 'Принять приглашение' })
          .click();
        await expect(receiver.getByRole('status')).toContainText(
          'Приглашение принято.',
        );
        expect((await receiver.request.get(orgPath)).status()).toBe(200);
        const profile = await receiver.request.get('/api/v1/auth/me');
        expect(await profile.json()).toMatchObject({ role: 'developer' });
        await receiver.getByRole('link', { name: 'Открыть кабинет' }).click();
        const delegated = receiver.getByRole('region', {
          name: 'Приглашения по электронной почте',
        });
        await expect(delegated.getByLabel('Email сотрудника')).toBeVisible();
        await expect(delegated.getByLabel('Роль в организации')).toHaveCount(0);
        await receiver.goto(valid);
        await expect(receiver.getByText(/^Ссылка недоступна/)).toBeVisible();
        await expect(
          receiver.getByRole('button', {
            name: 'Принять приглашение',
            exact: true,
          }),
        ).toHaveCount(0);
        return;
      }
      const outgoing = page.getByRole('region', {
        name: 'Исходящие приглашения',
        exact: true,
      });
      const incoming = receiver.getByRole('region', {
        name: 'Приглашения в организации',
        exact: true,
      });
      const unanswered = incoming
        .getByRole('listitem')
        .filter({ hasText: name });
      await expect(
        outgoing.getByText('Ожидающих приглашений нет.'),
      ).toBeVisible();
      const send = async () => {
        await outgoing.getByLabel('Код пользователя').fill(code);
        await outgoing.getByLabel('Роль в организации').selectOption('admin');
        await outgoing
          .getByRole('button', { name: 'Пригласить сотрудника', exact: true })
          .click();
        await expect(
          outgoing.getByRole('button', { name: 'Отозвать' }),
        ).toBeVisible();
        await incoming
          .getByRole('button', { name: 'Обновить приглашения' })
          .click();
        await expect(unanswered).toContainText('Администратор');
      };
      await send();
      expect((await receiver.request.get(orgPath)).status()).toBe(403);
      await outgoing.getByRole('button', { name: 'Отозвать' }).click();
      await expect(outgoing.getByText('Приглашение отозвано.')).toBeVisible();
      await incoming
        .getByRole('button', { name: 'Обновить приглашения' })
        .click();
      await expect(unanswered).toHaveCount(0);
      await send();
      await unanswered.getByRole('button', { name: 'Отклонить' }).click();
      await expect(incoming.getByText('Приглашение отклонено.')).toBeVisible();
      expect((await receiver.request.get(orgPath)).status()).toBe(403);
      await outgoing
        .getByRole('button', { name: 'Обновить приглашения' })
        .click();
      await expect(outgoing.getByRole('listitem')).toHaveCount(0);
      await send();
      await unanswered.getByRole('button', { name: 'Принять' }).click();
      await expect(
        incoming.getByText('Вы вступили в организацию «' + name + '».', {
          exact: true,
        }),
      ).toBeVisible();
      expect((await receiver.request.get(orgPath)).status()).toBe(200);
      const profile = await receiver.request.get('/api/v1/auth/me');
      expect(profile.status()).toBe(200);
      expect(await profile.json()).toMatchObject({
        role: 'buyer',
      });
      const delegated = receiver.getByRole('region', {
        name: 'Исходящие приглашения',
        exact: true,
      });
      await expect(delegated).toHaveCount(0);
    } finally {
      await other.close();
    }
  });
}
