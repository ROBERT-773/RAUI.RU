import { execFileSync } from 'node:child_process';
import { expect, type Locator, type Page } from '@playwright/test';

type Sample = 'portrait' | 'logo';

async function uploadSample(page: Page, input: Locator, kind: Sample) {
  const encoded = await page.evaluate((sample) => {
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 40;
    const ctx = canvas.getContext('2d')!;
    if (sample === 'portrait') {
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 40, 40);
    }
    ctx.fillStyle = 'blue';
    ctx.fillRect(40, 0, 40, 40);
    return canvas
      .toDataURL(sample === 'portrait' ? 'image/jpeg' : 'image/png')
      .split(',')[1]!;
  }, kind);
  let buffer = Buffer.from(encoded, 'base64');
  if (kind === 'portrait') {
    // EXIF orientation 6 rotates the red left half to the top of a vertical portrait.
    const exif = Buffer.from(
      'ffe1002245786966000049492a0008000000010012010300010000000600000000000000',
      'hex',
    );
    buffer = Buffer.concat([buffer.subarray(0, 2), exif, buffer.subarray(2)]);
  }
  await input.setInputFiles({
    name: kind === 'portrait' ? 'portrait.jpg' : 'logo.png',
    mimeType: kind === 'portrait' ? 'image/jpeg' : 'image/png',
    buffer,
  });
}

async function checkPixels(image: Locator, kind: Sample, cropped: boolean) {
  await expect(image).toBeVisible();
  await image.scrollIntoViewIfNeeded();
  // Firefox can scroll a lazy image into view before its request has started.
  await expect
    .poll(() =>
      image.evaluate(
        (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
      ),
    )
    .toBe(true);
  const pixels = await image.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const canvas = document.createElement('canvas');
    canvas.width = el.naturalWidth;
    canvas.height = el.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    const pixel = (fraction: number) =>
      Array.from(
        ctx.getImageData(
          canvas.width * fraction,
          canvas.height * fraction,
          1,
          1,
        ).data,
      );
    return {
      size: [canvas.width, canvas.height],
      first: pixel(0.25),
      last: pixel(0.75),
    };
  });
  expect(pixels.size).toEqual(
    cropped ? [512, 512] : kind === 'portrait' ? [40, 80] : [80, 40],
  );
  if (kind === 'portrait') expect(pixels.first[0]).toBeGreaterThan(220);
  else expect(pixels.first[3]).toBe(0);
  expect(pixels.last[2]).toBeGreaterThan(220);
  expect(pixels.last[3]).toBe(255);
}

export async function checkProfessionalImage(
  editor: Page,
  visitor: Page,
  listingId: string,
  agency?: { id: string; name: string },
) {
  // The publication journey and both browser contexts share the loopback API budget.
  const resetFixtureRateLimits = () =>
    execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
  resetFixtureRateLimits();
  const agencyId = agency?.id;
  const mutationTimeout = { timeout: 10000 };
  const alt = agencyId ? 'Логотип агентства' : 'Фото агента';
  const noun = agencyId ? 'логотип' : 'фото';
  const ownerPath =
    '/api/v1/search/professional-profile' +
    (agencyId ? '/agency/' + agencyId : '');
  const firstName = 'Агент ' + listingId;
  const name = agencyId ? 'Агентство ' + listingId : firstName + ' С.';
  const listing = '/listings/' + listingId;
  const role = agencyId ? 'Агентство недвижимости' : 'Агент по недвижимости';
  await editor.goto(
    agencyId ? '/account?section=company' : '/account?section=card',
  );
  if (agency) {
    const company = editor
      .getByRole('list', { name: 'Компании', exact: true })
      .getByRole('button', { name: agency.name, exact: true });
    await company.click();
    await expect(company).toHaveAttribute('aria-pressed', 'true');
  }
  const profileToggle = editor.getByText(
    agencyId ? 'Публичный профиль агентства' : 'Публичный профиль агента',
    { exact: true },
  );
  const nameField = editor.getByRole('textbox', {
    name: agencyId ? 'Название агентства' : 'Имя',
    exact: true,
  });
  await expect(nameField).toHaveCount(1);
  if (!(await nameField.isVisible())) await profileToggle.click();
  await expect(nameField).toBeVisible();
  if (agencyId) await nameField.fill(name);
  else {
    await editor
      .getByRole('textbox', { name: 'Фамилия (необязательно)', exact: true })
      .fill('Синицын', mutationTimeout);
    await nameField.fill(firstName, mutationTimeout);
    await editor
      .getByRole('textbox', { name: 'Отчество (при наличии)', exact: true })
      .fill('Тестович', mutationTimeout);
    await editor
      .locator('select[name="publicNameStyle"]')
      .selectOption({ label: 'Имя и первая буква фамилии' }, mutationTimeout);
  }
  const moscow = editor
    .getByRole('group', { name: 'Регионы работы', exact: true })
    .getByRole('checkbox', { name: 'Москва', exact: true });
  if (!(await moscow.isVisible()))
    await editor
      .locator('summary')
      .filter({ hasText: /^Регионы работы/ })
      .press('Enter');
  await expect(moscow).toBeVisible();
  await moscow.check();
  await expect(
    editor.getByRole('button', { name: 'Опубликовать', exact: true }),
  ).toBeDisabled();
  const [savedProfile] = await Promise.all([
    editor.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === ownerPath &&
        r.request().method() === 'PATCH',
      mutationTimeout,
    ),
    editor
      .getByRole('button', { name: 'Сохранить профиль', exact: true })
      .click(mutationTimeout),
  ]);
  expect(savedProfile.status(), 'Save profile metadata').toBe(200);
  const metadata = savedProfile.request().postDataJSON();
  expect(metadata).not.toHaveProperty('published');
  if (!agencyId)
    expect(metadata.nameParts).toEqual({
      lastName: 'Синицын',
      firstName,
      middleName: 'Тестович',
      publicStyle: 'initial',
    });
  expect(await savedProfile.json()).toMatchObject({ name, published: false });
  await expect(
    editor.getByText('Профиль скрыт в каталоге', { exact: true }),
  ).toBeVisible();
  const publish = async (visible: boolean) => {
    const [response] = await Promise.all([
      editor.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === ownerPath + '/publication' &&
          r.request().method() === 'PATCH',
        mutationTimeout,
      ),
      editor
        .getByRole('button', {
          name: visible ? 'Опубликовать' : 'Снять с публикации',
          exact: true,
        })
        .click(mutationTimeout),
    ]);
    expect(response.status(), 'Update public profile visibility').toBe(200);
    const request = response.request().postDataJSON();
    expect(request).toEqual({
      published: visible,
      expectedProfileVersion: expect.stringMatching(/^[0-9a-f]{64}$/),
      ...(visible && {
        expectedImageId:
          request.expectedImageId === null
            ? null
            : expect.stringMatching(/^[0-9a-f-]{36}$/),
      }),
    });
    await expect(
      editor.getByText(
        visible ? 'Профиль виден в каталоге' : 'Профиль скрыт в каталоге',
        { exact: true },
      ),
    ).toBeVisible();
  };
  await publish(true);
  const controls = editor.getByRole('region', { name: alt, exact: true });
  await expect(controls).toBeVisible();
  const card = visitor.getByRole('region', {
    name: 'Автор объявления',
  });
  const link = card.getByRole('link', { name, exact: true });
  const visitorImage = visitor.getByRole('img', { name: alt, exact: true });
  const followProfile = async () => {
    const href = await link.getAttribute('href', mutationTimeout);
    expect(href).toMatch(/^\/professionals\/[\da-f-]+$/);
    const url = new URL(href!, visitor.url()).href;
    await link.click(mutationTimeout);
    await expect(visitor).toHaveURL(url);
    await expect(
      visitor.getByRole('heading', { level: 1, name, exact: true }),
    ).toBeVisible();
  };
  const upload = async (kind: Sample, replacing: boolean) => {
    await uploadSample(
      editor,
      controls.getByLabel(
        agencyId
          ? 'Выбрать логотип'
          : replacing
            ? 'Выбрать другое фото'
            : 'Выбрать фото',
        { exact: true },
      ),
      kind,
    );
    if (!agencyId)
      await expect(
        controls.getByRole('img', {
          name: 'Предпросмотр круглого аватара',
          exact: true,
        }),
      ).toBeVisible();
    const [saved] = await Promise.all([
      editor.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === ownerPath + '/image' &&
          r.request().method() === 'PUT',
        mutationTimeout,
      ),
      controls
        .getByRole('button', {
          name: (replacing ? 'Заменить ' : 'Загрузить ') + noun,
          exact: true,
        })
        .click(mutationTimeout),
    ]);
    expect(saved.status(), 'Upload profile image').toBe(200);
    await visitor.goto(listing);
    await expect(
      visitor.getByRole('heading', {
        name: 'Связаться с продавцом',
        exact: true,
      }),
    ).toBeVisible();
    await expect(card.getByRole('heading')).toHaveText('Автор объявления');
    await checkPixels(
      card.getByRole('img', { name: alt, exact: true }),
      kind,
      !agencyId,
    );
    const src = await visitorImage.getAttribute('src');
    expect(src).toMatch(
      /^\/api\/v1\/search\/professionals\/[\da-f-]+\/image\/[\da-f-]+$/,
    );
    await followProfile();
    await expect(visitorImage).toHaveAttribute('src', src!);
    await checkPixels(visitorImage, kind, !agencyId);
    const media = await visitor.request.get(src!);
    expect(media.status()).toBe(200);
    expect(media.headers()['content-type']).toMatch(/^image\/webp/);
    expect(media.headers()['cache-control']).toMatch(/\bno-store\b/);
    return src!;
  };
  const cachedStatus = (src: string) =>
    visitor.evaluate(async (url) => (await fetch(url)).status, src);
  const first = await upload(agencyId ? 'logo' : 'portrait', false);
  const second = await upload(agencyId ? 'portrait' : 'logo', true);
  expect(second).not.toBe(first);
  resetFixtureRateLimits();
  expect(await cachedStatus(first)).toBe(404);
  const profilePath = new URL(visitor.url()).pathname;
  await publish(false);
  await visitor.goto(listing);
  await expect(card.getByText(role, { exact: true })).toBeVisible();
  await expect(link).toHaveCount(0);
  await expect(card.getByRole('img', { name: alt })).toHaveCount(0);
  expect((await visitor.request.get(profilePath)).status()).toBe(404);
  expect(await cachedStatus(second)).toBe(404);
  await publish(true);
  await visitor.goto(listing);
  await expect(card.getByRole('img', { name: alt })).toHaveAttribute(
    'src',
    second,
  );
  const [deleted] = await Promise.all([
    editor.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.startsWith(ownerPath + '/image/') &&
        r.request().method() === 'DELETE',
      mutationTimeout,
    ),
    controls
      .getByRole('button', {
        name: agencyId ? 'Удалить логотип' : 'Использовать инициалы',
        exact: true,
      })
      .click(mutationTimeout),
  ]);
  expect(deleted.status(), 'Delete profile image').toBe(200);
  await visitor.reload();
  await expect(card.getByRole('img', { name: alt })).toHaveCount(0);
  await followProfile();
  await expect(visitorImage).toHaveCount(0);
  expect(await cachedStatus(second)).toBe(404);
}
