import { continueWithIdentifier, readFixturePassword } from './sign-in';
import {
  test,
  expect,
  type Locator,
  type Page,
  type Request,
  type Response,
  type Route,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkProfessionalImage } from './professional-image';
import { nearbyMetroStations } from '../lib/nearby-metro';
import { invitationLink } from './invitation-mailbox';

// Each project runs in the same disposable database. Use a readable address
// in the form, and keep identifiers confined to API and routing assertions.
function titleLocation() {
  const streets = [
    'Тверской',
    'Садовой',
    'Лесной',
    'Новой',
    'Парковой',
    'Заречной',
  ];
  const sample = Number.parseInt(randomUUID().slice(0, 8), 16);
  return (
    'на ' +
    streets[sample % streets.length] +
    ' улице, дом ' +
    (1 + (Math.floor(sample / streets.length) % 240))
  );
}

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4//8/AAX+Av5Y8msOAAAAAElFTkSuQmCC',
  'base64',
);
function endpoint(response: Response, method: string, path: string) {
  return (
    response.request().method() === method &&
    new URL(response.url()).pathname === path
  );
}
async function login(
  page: Page,
  email: string,
  heading = 'Кабинет собственника',
) {
  await page.goto('/account');
  await continueWithIdentifier(page, email);
  await page.getByLabel('Пароль', { exact: true }).fill(readFixturePassword());
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: heading, exact: true }),
  ).toBeVisible();
}
function scenarioAgentEmail(project: string, scenario: string) {
  const identity =
    process.env.RAUI_E2E_SCENARIO_AGENTS === 'true'
      ? `${scenario}-${project}`
      : project;
  return `agent-${identity}@e2e.test`;
}
const listingsPath = '/account/listings';
const creationPath = listingsPath + '/new';
const saveTimeout = { timeout: 15000 };
const apartmentSaleAddress = 'Москва, Тверская улица, 19';
const apartmentSaleMetro = 'Тверская';
const listingPoint = { lat: 55.76, lon: 37.62 };
const tverskayaRoute = { walkMinutes: 9, transitMinutes: 6 };
const moreApartmentStations = [
  { name: 'Театральная', walkMinutes: 7, transitMinutes: null },
  { name: 'Чеховская', walkMinutes: 12, transitMinutes: 10 },
  { name: 'Пушкинская', walkMinutes: 13, transitMinutes: null },
] as const;
const moreApartmentStationAttributes = {
  additional_metro: moreApartmentStations[0].name,
  additional_metro_walk_minutes: moreApartmentStations[0].walkMinutes,
  metro_3: moreApartmentStations[1].name,
  metro_3_walk_minutes: moreApartmentStations[1].walkMinutes,
  metro_3_transit_minutes: moreApartmentStations[1].transitMinutes,
  metro_4: moreApartmentStations[2].name,
  metro_4_walk_minutes: moreApartmentStations[2].walkMinutes,
};

async function openManualAddress(form: Locator) {
  if (!(await form.getByLabel('Долгота', { exact: true }).isVisible()))
    await form.getByText('Уточнить адрес вручную', { exact: true }).click();
}

async function mockStationRoutes(page: Page, withAdditionalStations = false) {
  const nearby = nearbyMetroStations(listingPoint.lat, listingPoint.lon);
  const stationRoutes = [
    { name: apartmentSaleMetro, ...tverskayaRoute },
    ...(withAdditionalStations ? moreApartmentStations : []),
  ].map(({ name, walkMinutes, transitMinutes }) => {
    const station = nearby.find((candidate) => candidate.name === name);
    if (!station)
      throw new Error(`${name} отсутствует среди станций у тестового адреса.`);
    return { station, walkMinutes, transitMinutes };
  });
  await page.route('**/api/v1/geo/travel-time/stations', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const { targets } = request.postDataJSON() as {
      targets: { lat: number; lon: number }[];
    };
    await route.fulfill({
      json: {
        routes: targets.map(({ lat, lon }) => {
          const route = stationRoutes.find(
            ({ station }) => lat === station.lat && lon === station.lng,
          );
          return {
            walkMinutes: route?.walkMinutes ?? null,
            transitMinutes: route?.transitMinutes ?? null,
          };
        }),
      },
    });
  });
}

async function selectAdditionalStations(stations: Locator) {
  const options = stations.getByRole('list', { name: 'Варианты станций' });
  for (const [
    index,
    { name, walkMinutes },
  ] of moreApartmentStations.entries()) {
    await stations
      .getByRole('button', {
        name: index === 0 ? 'Вторая' : 'Добавить станцию',
        exact: true,
      })
      .click(saveTimeout);
    const option = options.getByRole('button', {
      name: new RegExp(`^${name}(?:\\s|$)`),
    });
    await expect(option).toContainText(
      `Пешком ${walkMinutes} мин`,
      saveTimeout,
    );
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
  }
}

async function revealKitchenArea(form: Locator) {
  const kitchen = form.getByLabel(/Площадь кухни, м²/);
  await expect(kitchen).toBeAttached(saveTimeout);
  const closedGroup = kitchen.locator('xpath=ancestor::details[not(@open)][1]');
  if (await closedGroup.count())
    await closedGroup.locator(':scope > summary').click(saveTimeout);
  await expect(kitchen).toBeVisible(saveTimeout);
  return kitchen;
}

async function selectTverskaya(form: Locator) {
  const metro = form
    .locator('details:not([open]) > summary')
    .filter({ hasText: 'Метро и МЦД' });
  await metro.click(saveTimeout);
  const stations = form.getByRole('group', {
    name: 'Ближайшие станции',
    exact: true,
  });
  const station = stations
    .getByRole('list', { name: 'Варианты станций' })
    .getByRole('button', {
      name: /^Тверская(?:\s|$)/,
    });
  await expect(station).toContainText('Пешком 9 мин', saveTimeout);
  await expect(station).toContainText('На транспорте 6 мин');
  await station.click();
  await expect(station).toHaveAttribute('aria-pressed', 'true');
  return stations;
}

async function openListingCreation(page: Page) {
  await page.goto(creationPath);
  await expect(
    page.locator('form.listing-wizard').getByRole('heading', { level: 1 }),
  ).toBeVisible();
}

async function openAgentInventory(page: Page) {
  const tabs = page.getByRole('navigation', {
    name: 'Быстрая навигация кабинета',
  });
  if (await tabs.isVisible()) {
    await tabs.getByRole('link', { name: 'Объекты', exact: true }).click();
    return;
  }
  await page
    .getByRole('navigation', { name: 'Разделы кабинета партнёра' })
    .getByRole('link', { name: 'Мои объявления', exact: true })
    .click();
}
// Browser projects share a disposable search index. The same title can
// legitimately describe multiple listings, but the listing ID must be unique.
function listingLinks(page: Page, path: string) {
  return page.locator(`a[href="${path}"], a[href^="${path}?"]`);
}
function searchResult(page: Page, path: string, title: string) {
  return page
    .getByRole('link', { name: title, exact: true })
    .and(listingLinks(page, path));
}

async function expectServerPhotos(images: Locator, count: number) {
  await expect(images).toHaveCount(count, saveTimeout);
  // A narrow viewport may leave offscreen images outside the lazy load margin.
  // Wait for the visible result. Windows WebKit can stall waiting for stable
  // animation frames even after the media worker and the image are ready.
  for (let i = 0; i < count; i++) {
    const photo = images.nth(i);
    await photo.evaluate((img) =>
      img.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expect(photo).toBeInViewport(saveTimeout);
  }
  await expect
    .poll(
      () =>
        images.evaluateAll(
          (elements) =>
            elements.filter(
              (img) =>
                img instanceof HTMLImageElement &&
                /^\/api\/v1\/media\/[^/]+\/(?:small|thumb)$/.test(
                  new URL(img.currentSrc || img.src, location.href).pathname,
                ) &&
                img.complete &&
                img.naturalWidth > 0 &&
                img.naturalHeight > 0 &&
                img.clientWidth > 0 &&
                img.clientHeight > 0 &&
                Number(getComputedStyle(img).opacity) > 0,
            ).length,
        ),
      saveTimeout,
    )
    .toBe(count);
}

async function interiorJpegs(page: Page) {
  return page.evaluate(
    async (assets) => {
      // Encode the project room fixtures as camera-like JPEGs, at the source resolution.
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      const images = await Promise.all(
        assets.map(async (asset) => {
          const img = new Image();
          img.src = 'data:image/webp;base64,' + asset;
          await img.decode();
          return img;
        }),
      );
      return Array.from({ length: 21 }, (_, i) => {
        const src = images[i % images.length]!;
        canvas.width = src.naturalWidth;
        canvas.height = Math.round(canvas.width * 0.75);
        ctx.drawImage(
          src,
          0,
          Math.floor((src.naturalHeight - canvas.height) / 2),
          canvas.width,
          canvas.height,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        return canvas.toDataURL('image/jpeg', 0.97 - 0.012 * i).split(',')[1]!;
      });
    },
    ['living', 'kitchen', 'bedroom', 'bathroom', 'facade'].map((n) =>
      readFileSync('components/admin-demo/assets/' + n + '.webp', 'base64'),
    ),
  );
}

async function uploadDraftPhotos(
  page: Page,
  draft: Locator,
  listingId: string,
  {
    withFloorPlan = false,
    previewAvailableOnStep = true,
    photoCount = 5,
    singleBatch = false,
  } = {},
) {
  const photoInput = draft.getByLabel('Добавить фотографию', { exact: true });
  const sources = draft.getByRole('group', {
    name: 'Загрузка фотографий',
    exact: true,
  });
  await expect(photoInput).toHaveAttribute('accept', 'image/*');
  await expect(photoInput).toHaveAttribute('multiple', '');
  expect(await photoInput.getAttribute('capture')).toBeNull();
  const camera = sources.getByLabel('Снять фото', { exact: true });
  await expect(camera).toHaveAttribute('capture', 'environment');
  expect(await camera.getAttribute('multiple')).toBeNull();
  const mobile = test.info().project.use.isMobile;
  if (mobile) {
    await expect(
      sources.getByText('Из галереи', { exact: true }),
    ).toBeVisible();
    await expect(
      sources.getByText('Снять фото', { exact: true }),
    ).toBeVisible();
    const galleryBox = await photoInput.boundingBox();
    const cameraBox = await camera.boundingBox();
    expect(galleryBox?.height).toBeGreaterThanOrEqual(44);
    expect(galleryBox?.height).toBeLessThan(72);
    expect(cameraBox?.height).toEqual(galleryBox?.height);
    expect(cameraBox?.y).toEqual(galleryBox?.y);
  }
  if (process.env.RAUI_CAPTURE_PHOTO_STEP && !previewAvailableOnStep) {
    await sources.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath('photo-sources.png'),
      scale: 'css',
    });
    if (mobile) {
      const help = sources.getByText('Открылось облако?', { exact: true });
      await help.click();
      const fallback = sources.getByLabel('Выбрать файлы на устройстве');
      await expect(fallback).toBeVisible();
      await fallback.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: test.info().outputPath('photo-help.png'),
        scale: 'css',
      });
      await help.click();
    }
  }
  const useInteriors =
    (process.env.RAUI_CAPTURE_WIZARD === '1' ||
      withFloorPlan ||
      photoCount > 5) &&
    !previewAvailableOnStep;
  const photos = useInteriors
    ? ['living', 'kitchen', 'bedroom', 'bathroom', 'facade'].map((name) =>
        readFileSync(
          'components/admin-demo/assets/' + name + '.webp',
          'base64',
        ),
      )
    : await page.evaluate(() => {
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
  const batchFiles =
    photoCount > 5 ? (await interiorJpegs(page)).slice(0, photoCount) : photos;
  expect(new Set(batchFiles).size).toBe(photoCount);
  const ext = photoCount > 5 ? 'jpg' : useInteriors ? 'webp' : 'png';
  for (let index = 0; index < batchFiles.length; index++) {
    const number = index + 1;
    await expect(photoInput).toBeEnabled();
    const uploadInput =
      index === 0 && mobile && !singleBatch ? camera : photoInput;
    const batch = index === 1 && !previewAvailableOnStep;
    const files = batchFiles
      .slice(
        index,
        singleBatch ? photoCount : index + (batch ? photoCount - 3 : 1),
      )
      .map((photo, offset) => ({
        name:
          offset === 1
            ? 'local-gallery'
            : `apartment-${number + offset}.${ext}`,
        mimeType:
          offset === 1
            ? 'application/octet-stream'
            : photoCount > 5
              ? 'image/jpeg'
              : useInteriors
                ? 'image/webp'
                : 'image/png',
        buffer: Buffer.from(photo, 'base64'),
      }));
    const chooser =
      mobile && !previewAvailableOnStep && index < 2
        ? (
            await Promise.all([
              page.waitForEvent('filechooser', { timeout: 10000 }),
              uploadInput.tap({ timeout: 10000 }),
            ])
          )[0]
        : null;
    if (chooser) expect(chooser.isMultiple()).toBe(singleBatch || index === 1);
    const uploaded = page.waitForResponse((value) =>
      endpoint(value, 'POST', '/api/v1/media'),
    );
    if (chooser) await chooser.setFiles(files);
    else await uploadInput.setInputFiles(files);
    expect((await uploaded).status()).toBe(201);
    index += files.length - 1;
    await expect(draft.getByText(`${index + 1} из 21`)).toBeVisible({
      timeout: photoCount > 5 ? 85000 : 10000,
    });
    if (index < 4 && previewAvailableOnStep)
      await expect(
        draft.getByRole('button', {
          name: 'Перейти к предпросмотру',
          exact: true,
        }),
      ).toBeDisabled();
  }
  if (withFloorPlan) {
    const planInput = draft.getByLabel('Добавить планировку', { exact: true });
    await expect(planInput).toBeEnabled();
    const uploaded = page.waitForResponse((response) =>
      endpoint(response, 'POST', '/api/v1/media'),
    );
    await planInput.setInputFiles({
      name: 'plan.png',
      mimeType: 'image/png',
      buffer: png,
    });
    expect((await uploaded).status()).toBe(201);
  }
  const expectedItems = photoCount + Number(withFloorPlan);
  const processingStart = Date.now();
  const countReady = async () => {
    const res = await page.request.get(`/api/v1/media/listing/${listingId}`);
    expect(res.status()).toBe(200);
    const items = (await res.json()) as { state: string }[];
    expect(items).toHaveLength(expectedItems);
    return items.filter((item) => item.state === 'ready').length;
  };
  if (photoCount > 5 && mobile && !previewAvailableOnStep) {
    const next = draft.getByRole('button', {
      name: 'Далее к описанию',
      exact: true,
    });
    await expect(next).toBeEnabled(saveTimeout);
    const readyAtTap = await countReady();
    const tapped = Date.now();
    await next.tap();
    await expect(draft.getByLabel('Описание', { exact: true })).toBeVisible(
      saveTimeout,
    );
    console.log(
      `Photo navigation: ${readyAtTap}/${photoCount} ready at tap, description visible in ${Date.now() - tapped} ms`,
    );
    await draft
      .getByRole('button', { name: 'Назад к фото', exact: true })
      .tap();
    await expect(next).toBeVisible(saveTimeout);
  }
  await expect
    .poll(countReady, { timeout: Math.max(30000, expectedItems * 6000) })
    .toBe(expectedItems);
  if (photoCount > 5)
    console.log(
      `Photo processing: ${photoCount} ready ${Date.now() - processingStart} ms after last upload`,
    );
  // The wizard must pick up completed media without a manual refresh.
  const thumbnails = draft
    .getByRole('region', { name: 'Файлы объявления' })
    .getByRole('img', { name: 'Фотография объекта', exact: true });
  await expectServerPhotos(thumbnails, photoCount);
  if (mobile && !previewAvailableOnStep) {
    const last = thumbnails.last();
    await last.evaluate((img) =>
      img.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    const next = draft.getByRole('button', {
      name: 'Далее к описанию',
      exact: true,
    });
    await expect(next).toBeEnabled(saveTimeout);
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await expect(next).toBeInViewport({ ratio: 0.99 });
    const tile = (await last.boundingBox())!;
    expect(tile.y + tile.height).toBeLessThanOrEqual(
      (await next.boundingBox())!.y,
    );
    expect(
      await next.evaluate((button) => {
        const r = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
        );
      }),
    ).toBe(true);
  }
}

async function openDraftPreview(page: Page, draft: Locator) {
  const priceStep = (await draft.locator('[data-price-actions]').count()) > 0;
  // On the mobile inventory bar, "Предпросмотр" only scrolls to the live view.
  const openPreview =
    !priceStep && test.info().project.use.isMobile
      ? draft
          .locator('[data-editor-bar]')
          .getByRole('button', { name: 'К публикации', exact: true })
      : draft.getByRole('button', {
          name: priceStep ? 'Предпросмотр' : 'Перейти к предпросмотру',
          exact: true,
        });
  await expect(
    draft.locator('p').filter({
      hasText:
        /Для отправки нужно|Сохраните изменения перед отправкой|Перед отправкой сохраните описание|Заполните обязательные характеристики/,
    }),
  ).toHaveText([]);
  await expect(openPreview).toBeEnabled();
  await openPreview.click();
  const preview = page.getByRole('region', {
    name: 'Сохранённые данные объявления',
    exact: true,
  });
  await expect(
    page.getByRole('heading', {
      name: 'Предпросмотр объявления',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    preview.getByRole('img', { name: 'Фото в предпросмотре', exact: true }),
  ).toHaveCount(5);
  return preview;
}

async function submitReviewedDraft(
  page: Page,
  draft: Locator,
  listingId: string,
) {
  await page
    .getByRole('button', { name: 'Отправить на модерацию', exact: true })
    .click();
  await expect(
    page.getByText(
      'Объявление отправлено на модерацию. Оно появится после одобрения.',
      {
        exact: true,
      },
    ),
  ).toBeVisible({ timeout: 15000 });
  if (new URL(page.url()).pathname === '/account/listings/new') {
    await expect(
      page.getByRole('heading', { name: 'На модерации', exact: true }),
    ).toBeFocused();
    await expect(
      page
        .locator('#content')
        .getByRole('link', { name: 'Мои объявления', exact: true }),
    ).toHaveAttribute('href', '/account/listings');
  } else {
    await expect(
      draft.getByText('Статус: На модерации', { exact: true }),
    ).toBeVisible();
  }
  expect(
    (
      await page.request.get('/api/v1/listings/' + listingId + '/public')
    ).status(),
  ).toBe(404);
}

async function checkPublishedRentalContactModes(
  owner: Page,
  guest: Page,
  listingId: string,
  phone: string,
) {
  const profile = await owner.context().newPage();
  try {
    await profile.goto('/account?section=contacts');
    const setting = profile.getByLabel('Способ связи для всех объявлений');
    const card = '/listings/' + listingId;
    const contactAction = 'Связаться с автором';
    const author = guest.getByRole('complementary', {
      name: 'Автор объявления',
      exact: true,
    });
    const reveal = author.getByRole('button', {
      name: 'Показать телефон',
      exact: true,
    });
    const message = author.getByRole('button', {
      name: 'Написать автору',
      exact: true,
    });
    for (const mode of ['both', 'calls', 'messages'] as const) {
      if ((await setting.inputValue()) !== mode) {
        const saving = profile.waitForResponse((response) =>
          endpoint(response, 'PATCH', '/api/v1/account/contact-settings'),
        );
        await setting.selectOption(mode);
        await profile
          .getByRole('button', { name: 'Сохранить изменения', exact: true })
          .click();
        expect((await saving).status()).toBe(200);
      }
      await guest.goto('about:blank');
      const response = await guest.goto(card);
      expect(response?.status()).toBe(200);
      expect(await response!.text()).not.toContain(phone);
      const contactShortcut = guest.getByRole('link', {
        name: contactAction,
        exact: true,
      });
      const compactContact = await guest.evaluate(
        () => window.matchMedia('(max-width: 51.999rem)').matches,
      );
      if (compactContact) {
        await expect(contactShortcut).toHaveAttribute(
          'href',
          '#seller-contact',
        );
      } else {
        await expect(contactShortcut).toHaveCount(0);
      }
      const heading = guest.getByRole('heading', {
        name: contactAction,
        exact: true,
      });
      await expect(heading).toHaveCount(1);
      await expect(heading).toHaveAttribute('id', 'seller-contact');
      await expect(heading.and(author.getByRole('heading'))).toBeVisible();
      const actions = guest.getByRole('button', {
        name: 'Действия',
        exact: true,
      });
      const compactActions = await actions.isVisible();
      if (compactActions) await actions.click();
      await expect(
        guest.getByRole('link', { name: 'Пожаловаться на объявление' }),
      ).toHaveAttribute(
        'href',
        '/support?write=1&topic=complaint&listing=' + listingId,
      );
      if (compactActions) {
        await actions.press('Escape');
        await expect(actions).toHaveAttribute('aria-expanded', 'false');
      }
      if (mode === 'calls') await expect(message).toHaveCount(0);
      else await expect(message).toBeVisible();
      if (mode === 'messages') {
        await expect(reveal).toHaveCount(0);
        const contact = await guest.request.get(
          '/api/v1' + card + '/public/contact',
        );
        expect(await contact.json()).toEqual({
          messagesAllowed: true,
          phones: [],
        });
      } else {
        await reveal.click();
        await expect(
          guest.getByRole('link', { name: /Телефон 1/ }),
        ).toHaveAttribute('href', 'tel:' + phone);
      }
    }
  } finally {
    await profile.close();
  }
}

async function approveListing(
  staff: Page,
  listingId: string,
  title: string,
  revision?: {
    caseId: string;
    listingVersion: number;
    description: string;
    photoId: string;
  },
  photoCount = 5,
) {
  if (!revision) {
    await staff.goto('/admin/login');
    await staff
      .getByLabel('Электронная почта', { exact: true })
      .fill('admin@e2e.test');
    await staff
      .getByLabel('Пароль', { exact: true })
      .fill(readFixturePassword());
    const [signIn] = await Promise.all([
      staff.waitForResponse(
        (response) =>
          endpoint(response, 'POST', '/api/v1/auth/staff-sign-in/password'),
        saveTimeout,
      ),
      staff.getByRole('button', { name: 'Войти', exact: true }).click(),
    ]);
    expect(signIn.status()).toBe(201);
    await expect(
      staff.getByRole('heading', { name: 'Обзор портала', exact: true }),
    ).toBeVisible(saveTimeout);
  }

  // The desk opens the first case automatically, before the queue is rendered.
  const materials = new Map<string, Response>();
  const collect = (response: Response) => {
    const path = new URL(response.url()).pathname;
    if (
      path.startsWith('/api/v1/admin/moderation/') &&
      path.endsWith('/materials')
    )
      materials.set(path, response);
  };
  staff.on('response', collect);
  let caseId: string;
  try {
    const [queue] = await Promise.all([
      staff.waitForResponse(
        (response) => endpoint(response, 'GET', '/api/v1/admin/moderation'),
        saveTimeout,
      ),
      staff.goto('/admin/moderation', saveTimeout),
    ]);
    expect(queue.status(), 'Загрузка очереди проверки').toBe(200);
    const cases = (await queue.json()) as {
      id: string;
      listing_id: string;
      listing_version: number;
      state: string;
      title: string;
    }[];
    const index = cases.findIndex(
      (row) =>
        row.listing_id === listingId &&
        row.state === (revision ? 'pending_edit' : 'pending'),
    );
    expect(index, 'Объявление есть в очереди').toBeGreaterThanOrEqual(0);
    const current = cases[index]!;
    expect(current.title).toBe(title);
    caseId = current.id;
    if (revision) {
      expect(caseId).toBe(revision.caseId);
      expect(current.listing_version).toBe(revision.listingVersion);
    }
    if (index > 0) {
      const row = staff.locator('.rd-staff-queue button').nth(index);
      await expect(row).toContainText(title, saveTimeout);
      await row.click(saveTimeout);
    }
    const path = `/api/v1/admin/moderation/${caseId}/materials`;
    await expect.poll(() => materials.has(path), saveTimeout).toBe(true);
    const response = materials.get(path)!;
    expect(response.status(), 'Загрузка материалов объявления').toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      caseId,
      listingVersion: current.listing_version,
      canDecide: true,
      listing: { id: listingId, title, version: current.listing_version },
    });
    if (revision) {
      expect(body).toMatchObject({
        activeEdit: true,
        listing: { description: revision.description },
        media: expect.arrayContaining([
          expect.objectContaining({
            id: revision.photoId,
            kind: 'photo',
            state: 'ready',
          }),
        ]),
      });
      await expect(
        staff.getByText('Изменение объявления', { exact: true }),
      ).toBeVisible(saveTimeout);
      await expect(
        staff.getByText(revision.description, { exact: true }),
      ).toBeVisible();
    }
  } finally {
    staff.off('response', collect);
  }
  await expect(
    staff.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible(saveTimeout);
  await staff
    .getByRole('button', { name: 'Все фото · ' + photoCount, exact: true })
    .click(saveTimeout);
  const album = staff.getByRole('dialog', { name: 'Фотографии объекта' });
  const thumbnails = album
    .getByRole('button', { name: /^Открыть фото \d+$/ })
    .locator('img');
  await expect(thumbnails).toHaveCount(photoCount);
  await expect
    .poll(() =>
      thumbnails.evaluateAll(
        (images: HTMLImageElement[], { prefix, count }) =>
          images.length === count &&
          new Set(images.map((image) => image.src)).size === count &&
          images.every(
            (image) =>
              image.complete &&
              image.naturalWidth > 0 &&
              new URL(image.src).pathname.startsWith(prefix),
          ),
        {
          prefix: `/api/v1/admin/moderation/${caseId}/media/`,
          count: photoCount,
        },
      ),
    )
    .toBe(true);
  await album.getByRole('button', { name: 'Закрыть галерею' }).click();
  const approve = staff.getByRole('button', { name: 'Одобрить', exact: true });
  await expect(approve).toBeEnabled();
  const [decision] = await Promise.all([
    staff.waitForResponse(
      (value) =>
        endpoint(value, 'POST', `/api/v1/admin/moderation/${caseId}/decision`),
      saveTimeout,
    ),
    approve.click(saveTimeout),
  ]);
  expect(decision.request().postDataJSON()).toMatchObject({
    decision: 'approve',
    reason: expect.stringMatching(/\S/),
  });
  expect(decision.status()).toBe(201);
  expect(await decision.json()).toMatchObject({
    listingId,
    status: 'published',
  });
  await expect(
    staff.getByRole('status').filter({ hasText: 'Проверка завершена' }),
  ).toHaveText('Проверка завершена', saveTimeout);
}

function resetE2eRateLimits() {
  execFileSync(process.execPath, ['../api/scripts/e2e-reset-limits.mjs']);
}

test.beforeEach(resetE2eRateLimits);

test('owner saves a draft, uploads five photos and publishes only after staff approval', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(360000);
  page.setDefaultTimeout(20000);
  const title = `Офис в бизнес-центре ${titleLocation()}`;
  let listingId: string | undefined;
  let cleanupFailure: { error: unknown } | undefined;
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  try {
    await login(page, `quota-${info.project.name}@e2e.test`);
    await page.goto(listingsPath);
    const baselineResponse = await page.request.get(
      '/api/v1/account/publication-quota',
    );
    expect(baselineResponse.status()).toBe(200);
    const baseline = (await baselineResponse.json()) as {
      applies: boolean;
      limit: number;
      publishedObjects: number;
      remaining: number;
      monthly: {
        limit: number;
        used: number;
        remaining: number;
        resetsAt: string;
      };
    };
    expect(baseline.applies).toBe(true);
    expect(baseline.limit).toBe(1);
    expect(baseline.monthly.limit).toBe(3);
    const afterPublication = {
      ...baseline.monthly,
      used: baseline.monthly.used + 1,
      remaining: baseline.monthly.remaining - 1,
    };
    expect(baseline.publishedObjects).toBeLessThan(baseline.limit);
    const quotaPanel = page.getByRole('region', {
      name: 'Лимит публикации объектов',
    });
    await expect(quotaPanel).toContainText(
      `Активных объявлений: ${baseline.publishedObjects} из 1. Свободных мест: ${baseline.remaining}.`,
    );
    await openListingCreation(page);
    await expect(quotaPanel).toHaveCount(0);
    const creation = page.locator('form.listing-wizard');
    await creation.getByRole('button', { name: 'Сдать', exact: true }).click();
    await creation
      .getByRole('button', { name: 'Сдать надолго', exact: true })
      .click();
    await creation
      .getByRole('button', { name: 'Коммерческая недвижимость', exact: true })
      .click();
    await creation
      .getByLabel('Тип коммерческого помещения')
      .selectOption('Офис');
    await expect(creation.locator('time')).toBeVisible();
    const next = creation.getByRole('button', {
      name: /^(Указать адрес|К характеристикам)$/,
    });
    await next.click();
    await openManualAddress(creation);
    await creation
      .getByRole('combobox', { name: 'Регион', exact: true })
      .selectOption('moscow');
    await creation
      .getByLabel('Адрес', { exact: true })
      .fill('Москва, Тверская улица, 15');
    await creation
      .getByLabel('Населённый пункт', { exact: true })
      .fill('Москва');
    await creation.getByLabel('Долгота', { exact: true }).fill('37.61');
    await creation.getByLabel('Широта', { exact: true }).fill('55.75');
    await expect(creation.locator('time')).toBeVisible();
    await expect(next).toBeEnabled();
    await next.press('Enter');
    await expect(
      creation.getByRole('heading', {
        name: 'Параметры объекта',
        exact: true,
        level: 1,
      }),
    ).toBeFocused();
    await expect(creation.getByLabel(/Площадь кухни, м²/)).toHaveCount(0);
    await creation
      .locator('select[name="commercial_building_use"]')
      .selectOption('business_center');
    for (const [name, option] of [
      ['Класс здания', 'B+'],
      ['Отделка помещения', 'С отделкой'],
    ] as const) {
      const collapsed = creation.locator('details:not([open])').filter({
        has: page.locator('legend', { hasText: name }),
      });
      if (await collapsed.count())
        await collapsed.locator(':scope > summary').click();
      const choices = creation.getByRole('group', { name, exact: true });
      const label = choices.getByText(option, { exact: true });
      if (info.project.use.hasTouch) await label.tap();
      else await label.click();
      await expect(
        choices.getByRole('radio', { name: option, exact: true }),
      ).toBeChecked();
    }
    const area = creation.locator('input[name="area"]:not([type=hidden])');
    await expect(area).toBeEmpty();
    const areaSaved = page.waitForResponse((response) => {
      const request = response.request();
      return (
        request.method() === 'PUT' &&
        new URL(response.url()).pathname.startsWith(
          '/api/v1/account/listing-drafts/',
        ) &&
        request.postDataJSON()?.form?.attributes?.area === '54'
      );
    });
    await area.pressSequentially('54');
    await area.press('Tab');
    expect((await areaSaved).status()).toBe(200);
    await expect(area).toHaveValue('54');
    await expect(creation.locator('time')).toBeVisible();
    const response = await createListingDraft(page, creation);
    const payload = response.request().postDataJSON();
    expect(payload).toMatchObject({
      dealType: 'long_rent',
      property: {
        category: 'commercial',
        attributes: {
          commercial_property_type: 'Офис',
          commercial_building_use: 'business_center',
          commercial_building_class: 'B+',
          commercial_finish: 'С отделкой',
        },
      },
    });
    expect(payload).not.toHaveProperty('title');
    expect(payload).not.toHaveProperty('price');
    listingId = ((await response.json()) as { id: string }).id;
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === creationPath &&
        url.searchParams.get('listing') === listingId,
    );
    const draft = page.locator('#listing-editor');
    const stage = (name: string) =>
      draft.getByRole('heading', { name, exact: true, level: 1 });
    const action = (name: string) =>
      draft.getByRole('button', { name, exact: true });
    const path = '/api/v1/listings/' + listingId;
    await expect(stage('Фото и видео')).toBeVisible(saveTimeout);
    await expect(
      draft.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    await expect(action('Предпросмотр')).toBeHidden();
    await expect(action('Отправить на модерацию')).toHaveCount(0);
    const photoProgress = page
      .locator('nav[aria-label="Шаги подачи"] button')
      .filter({ hasText: 'Фото и видео' });
    const missingPhotos = draft.getByText(
      'Для публикации нужно минимум 3 прошедших проверку фото. Прошло: 0. Не хватает: 3.',
    );
    await expect(missingPhotos).toBeVisible();
    await action('Далее к описанию').click();
    await expect(stage('Описание')).toBeFocused(saveTimeout);
    await expect(photoProgress).toContainText('Не готово');
    await expect(photoProgress).not.toHaveAttribute('data-complete');
    const photoMeter = draft.getByText('Фото для модерации · 0 из 3', {
      exact: true,
    });
    await expect(photoMeter).toBeVisible();
    await action('Назад к фото').click();
    await expect(missingPhotos).toBeVisible();
    await uploadDraftPhotos(page, draft, listingId, {
      previewAvailableOnStep: false,
    });
    await expect(missingPhotos).toHaveCount(0);
    await action('Далее к описанию').click();
    await expect(stage('Описание')).toBeFocused(saveTimeout);
    await expect(photoProgress).toHaveAttribute('data-complete', 'true');
    await expect(photoProgress).not.toContainText('Не готово');
    await expect(photoMeter).toHaveCount(0);
    const savedDescription =
      'Тестовое объявление для проверки публикации и поиска.';
    await draft.getByLabel('Название', { exact: true }).fill(title);
    await draft.getByLabel('Описание', { exact: true }).fill(savedDescription);
    const [descriptionSaved] = await Promise.all([
      page.waitForResponse(
        (value) => endpoint(value, 'PATCH', path),
        saveTimeout,
      ),
      action('К цене и условиям').click(saveTimeout),
    ]);
    expect(descriptionSaved.status(), await descriptionSaved.text()).toBe(200);
    expect(await descriptionSaved.json()).toMatchObject({
      title,
      description: savedDescription,
    });
    expect(descriptionSaved.request().postDataJSON()).not.toHaveProperty(
      'price',
    );
    await expect(stage('Цена и условия')).toBeFocused(saveTimeout);
    const price = draft.getByLabel('Цена, ₽ в месяц', { exact: true });
    await expect(price).toBeEmpty();
    await price.fill('50000');
    const lease = draft.locator('select[name="commercialLeaseType"]');
    const vat = draft.locator('select[name="commercialVat"]');
    await expect(lease).toHaveAccessibleName('Вид аренды');
    await expect(lease).not.toHaveAttribute('aria-invalid', 'true');
    await expect(vat).toHaveAccessibleName('НДС');
    await lease.selectOption('direct', saveTimeout);
    await vat.selectOption('exempt', saveTimeout);
    await draft.getByLabel('Залог, ₽', { exact: true }).fill('0');
    await draft
      .getByRole('group', { name: 'Комиссия агента', exact: true })
      .getByRole('button', { name: 'Без комиссии', exact: true })
      .click();
    await draft
      .getByRole('combobox', { name: 'Коммунальные платежи', exact: true })
      .selectOption({ label: 'Оплачиваются отдельно' });
    await expect(action('Предпросмотр')).toBeEnabled();
    const [priceSaved] = await Promise.all([
      page.waitForResponse(
        (value) => endpoint(value, 'PATCH', path),
        saveTimeout,
      ),
      action('Сохранить').click(saveTimeout),
    ]);
    expect(priceSaved.status(), await priceSaved.text()).toBe(200);
    const persisted = await priceSaved.json();
    expect(Number(persisted.price)).toBe(50000);
    expect(persisted).toMatchObject({
      id: listingId,
      status: 'draft',
      title,
      description: savedDescription,
      terms: {
        commercialLeaseType: 'direct',
        commercialVat: 'exempt',
        deposit: 0,
        commission: 0,
        utilitiesIncluded: false,
      },
    });
    await expect(
      page.getByText('Изменения сохранены.', { exact: true }),
    ).toBeVisible();
    const draftQuota = await page.request.get(
      '/api/v1/account/publication-quota',
    );
    expect(draftQuota.status()).toBe(200);
    expect(await draftQuota.json()).toEqual(baseline);
    // Reopen the persisted draft from the inventory.
    await page.goto(listingsPath);
    await page
      .getByRole('button', { name: `Продолжить: ${title}`, exact: true })
      .click(saveTimeout);
    await expect(draft.getByLabel('Описание', { exact: true })).toHaveValue(
      savedDescription,
      saveTimeout,
    );
    await expect(price).toHaveValue(/^50 000(?:,00)?$/);
    await expect(lease).toBeVisible();
    await expect(lease).toHaveValue('direct');
    await expect(vat).toHaveValue('exempt');
    const contactSettings = draft.getByRole('region', {
      name: 'Контакты объявления',
    });
    const number = contactSettings.getByRole('checkbox');
    await expect(number).toBeChecked();
    const phone =
      (await number.locator('..').innerText()).match(/\+7\d{10}$/)?.[0] ?? '';
    expect(phone).toMatch(/^\+7\d{10}$/);
    for (const checked of [false, true]) {
      const selecting = page.waitForResponse((response) =>
        endpoint(
          response,
          'PUT',
          '/api/v1/listings/' + listingId + '/contact-settings',
        ),
      );
      await number.click();
      expect((await selecting).status()).toBe(200);
      await expect(number).toBeChecked({ checked });
    }
    await openDraftPreview(page, draft);
    await submitReviewedDraft(page, draft, listingId);
    expect((await visitor.request.get(`/listings/${listingId}`)).status()).toBe(
      404,
    );
    await approveListing(staff, listingId, title);
    // Public visibility is checked through an independent visitor with no seller session.
    const publicResponse = await visitor.goto(`/listings/${listingId}`);
    expect(publicResponse?.status()).toBe(200);
    await checkPublishedRentalContactModes(page, visitor, listingId, phone);
    await expect(
      visitor.getByRole('heading', { name: title, exact: true }),
    ).toBeVisible();
    const rentalTerms = visitor.locator('section').filter({
      has: visitor.getByRole('heading', {
        name: 'Условия аренды',
        exact: true,
      }),
    });
    await expect(
      visitor.getByRole('link', { name: 'Редактировать объявление' }),
    ).toHaveCount(0);
    await expect(rentalTerms.getByText('0 ₽', { exact: true })).toBeVisible();
    await expect(
      rentalTerms.getByText('Без комиссии', { exact: true }),
    ).toBeVisible();
    await expect(rentalTerms.getByText('Нет', { exact: true })).toBeVisible();
    await expect(
      rentalTerms.getByText('Прямая аренда', { exact: true }),
    ).toBeVisible();
    await expect(
      rentalTerms.getByText('Без НДС', { exact: true }),
    ).toBeVisible();
    await expect(
      rentalTerms.getByText('925,93 ₽/м² в месяц', { exact: true }),
    ).toBeVisible();
    const searchDefinition = {
      category: 'commercial',
      dealType: 'long_rent',
      attributes: {
        commercial_property_type: 'Офис',
        commercial_building_class: 'B+',
        commercial_finish: 'С отделкой',
        area: { min: 50, max: 60 },
        rent_deposit: { max: 0 },
        rent_commission: { max: 0 },
        utilities_included: false,
      },
    };
    const searchPath =
      '/search?' +
      new URLSearchParams({
        definition: JSON.stringify(searchDefinition),
      });
    await expect(async () => {
      await visitor.goto(searchPath);
      await expect(
        searchResult(visitor, '/listings/' + listingId, title),
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000 });
    const publishedQuota = await page.request.get(
      '/api/v1/account/publication-quota',
    );
    expect(publishedQuota.status()).toBe(200);
    expect(await publishedQuota.json()).toEqual({
      ...baseline,
      publishedObjects: baseline.publishedObjects + 1,
      remaining: baseline.remaining - 1,
      monthly: afterPublication,
    });
    await page.goto(listingsPath);
    await expect(quotaPanel).toContainText(
      `Публикаций за месяц: ${afterPublication.used} из 3. Осталось: ${afterPublication.remaining}.`,
    );
    await expect(quotaPanel).toContainText(
      `Активных объявлений: ${baseline.publishedObjects + 1} из 1. Свободных мест: ${baseline.remaining - 1}.`,
    );

    await page.goto('/listings/' + listingId);
    await expect(page.locator('#seller-contact')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Редактировать объявление' }),
    ).toBeInViewport();
    await page.getByRole('link', { name: 'Редактировать объявление' }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === listingsPath &&
        url.searchParams.get('listing') === listingId &&
        url.searchParams.get('edit') === '1',
    );
    const activeEditor = page.locator('#listing-editor');
    await expect(
      activeEditor.getByRole('heading', {
        name: 'Редактирование объявления',
        exact: true,
      }),
    ).toBeVisible(saveTimeout);
    await expect(
      activeEditor.getByRole('textbox', { name: 'Название', exact: true }),
    ).toHaveValue(title);
    await expect(
      activeEditor.getByText('Статус: Опубликовано', { exact: true }),
    ).toBeVisible();
    await expect(
      activeEditor.getByRole('link', {
        name: 'Открыть опубликованное объявление',
        exact: true,
      }),
    ).toHaveAttribute('href', '/listings/' + listingId);
    const description = activeEditor.getByRole('textbox', {
      name: 'Описание',
      exact: true,
    });
    expect((await visitor.request.get(`/listings/${listingId}`)).status()).toBe(
      200,
    );
    await expect(
      activeEditor.getByRole('region', {
        name: 'Сохранённые данные объявления',
      }),
    ).toHaveCount(0);
    await expect(description).toHaveValue(
      'Тестовое объявление для проверки публикации и поиска.',
    );
    await expect(
      activeEditor.getByRole('textbox', { name: 'Адрес', exact: true }),
    ).toHaveCount(0);
    const correctedDescription =
      'Уточнённое описание опубликованного ранее офиса.';
    await description.fill(correctedDescription);
    const files = activeEditor.getByRole('region', {
      name: 'Файлы объявления',
    });
    const firstPhoto = files.getByRole('listitem').first();
    if (info.project.use.hasTouch) {
      const editPhoto = firstPhoto.getByRole('button', {
        name: /^Редактировать — /,
      });
      await expect(editPhoto).toBeVisible();
      await editPhoto.tap();
    } else {
      await firstPhoto.hover();
    }
    const removePhoto = firstPhoto.getByRole('button', {
      name: 'Удалить фото',
      exact: true,
    });
    await expect(removePhoto).toBeVisible();
    await removePhoto.click();
    await expect(files.getByText('4 из 21')).toBeVisible();
    const photoInput = files
      .getByRole('group', { name: 'Загрузка фотографий', exact: true })
      .getByLabel('Добавить фотографию', { exact: true });
    await expect(photoInput).toBeEnabled();
    const replacement = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.startsWith(
          '/api/v1/media/active-edit/',
        ),
    );
    await photoInput.setInputFiles({
      name: 'replacement.png',
      mimeType: 'image/png',
      buffer: png,
    });
    const uploaded = await replacement;
    expect(uploaded.status()).toBe(201);
    const { id: stagedPhotoId } = (await uploaded.json()) as { id: string };
    expect(
      (
        await visitor.request.get('/api/v1/media/' + stagedPhotoId + '/small')
      ).status(),
    ).toBe(404);
    await expect(files.getByText('5 из 21', { exact: true })).toBeVisible(
      saveTimeout,
    );
    const saveActiveEditor = activeEditor.getByRole('button', {
      name: 'Сохранить изменения',
      exact: true,
    });
    await expect(saveActiveEditor).toBeEnabled(saveTimeout);
    const savedEdit = page.waitForResponse((response) =>
      endpoint(response, 'PATCH', `/api/v1/listings/${listingId}/active-edit`),
    );
    await saveActiveEditor.click();
    const edited = await savedEdit;
    expect(edited.status()).toBe(200);
    const editedBody = (await edited.json()) as {
      revision: { moderationCaseId: string; listingVersion: number };
    };
    expect(editedBody).toMatchObject({
      state: 'pending',
      listing: {
        id: listingId,
        status: 'published',
        description: 'Тестовое объявление для проверки публикации и поиска.',
      },
      revision: {
        moderationCaseId: expect.any(String),
        listingVersion: expect.any(Number),
        fields: { description: correctedDescription },
      },
    });
    await expect(page.getByText(/Правки отправлены на проверку/)).toBeVisible();
    resetE2eRateLimits();
    const publicListingPath = '/listings/' + listingId;
    const publicDescription = visitor.locator('main section').filter({
      has: visitor.getByRole('heading', { name: 'Описание', exact: true }),
    });
    expect((await visitor.goto(publicListingPath))?.status()).toBe(200);
    await expect(
      publicDescription.getByText(
        'Тестовое объявление для проверки публикации и поиска.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      (
        await visitor.request.get('/api/v1/media/' + stagedPhotoId + '/small')
      ).status(),
    ).toBe(404);
    await approveListing(staff, listingId, title, {
      caseId: editedBody.revision.moderationCaseId,
      listingVersion: editedBody.revision.listingVersion,
      description: correctedDescription,
      photoId: stagedPhotoId,
    });
    expect((await visitor.goto(publicListingPath))?.status()).toBe(200);
    await expect(
      publicDescription.getByText(correctedDescription, { exact: true }),
    ).toBeVisible();
    expect(
      (
        await visitor.request.get('/api/v1/media/' + stagedPhotoId + '/small')
      ).status(),
    ).toBe(200);

    await page.goto(`/account/listings?listing=${listingId}`);
    await draft
      .getByRole('button', { name: 'Действия: Управление публикацией' })
      .click(saveTimeout);
    const paused = page.waitForResponse((value) =>
      endpoint(value, 'POST', `/api/v1/listings/${listingId}/transitions`),
    );
    await draft
      .getByRole('button', { name: 'Приостановить', exact: true })
      .click(saveTimeout);
    expect((await paused).status()).toBe(201);
    expect((await visitor.request.get(`/listings/${listingId}`)).status()).toBe(
      404,
    );
    const releasedQuota = await page.request.get(
      '/api/v1/account/publication-quota',
    );
    expect(releasedQuota.status()).toBe(200);
    expect(await releasedQuota.json()).toEqual({
      ...baseline,
      monthly: afterPublication,
    });
    await quotaPanel
      .getByRole('button', { name: 'Обновить лимит публикации', exact: true })
      .click();
    await expect(quotaPanel).toContainText(
      `Активных объявлений: ${baseline.publishedObjects} из 1. Свободных мест: ${baseline.remaining}.`,
    );
    resetE2eRateLimits();
    await openListingCreation(page);
    await fillApartmentDetails(creation);
    const savedSecond = await createListingDraft(page, creation);
    const { id: secondId } = (await savedSecond.json()) as { id: string };
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === creationPath &&
        url.searchParams.get('listing') === secondId,
      saveTimeout,
    );
    const secondDraft = page.locator('#listing-editor');
    await expect(
      secondDraft.getByRole('heading', { name: 'Фото и видео', exact: true }),
    ).toBeVisible(saveTimeout);
    await expect(
      secondDraft.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    const finalQuota = await page.request.get(
      '/api/v1/account/publication-quota',
    );
    expect(finalQuota.status()).toBe(200);
    expect(await finalQuota.json()).toEqual({
      ...baseline,
      monthly: afterPublication,
    });
    await page.goto(listingsPath);
    await expect(quotaPanel).toContainText(
      `Публикаций за месяц: ${afterPublication.used} из 3. Осталось: ${afterPublication.remaining}.`,
    );
    await expect(quotaPanel).toContainText(
      `Активных объявлений: ${baseline.publishedObjects} из 1. Свободных мест: ${baseline.remaining}.`,
    );
  } finally {
    try {
      if (listingId) {
        resetE2eRateLimits();
        const current = await page.request.get(
          `/api/v1/listings/${listingId}`,
          saveTimeout,
        );
        expect(current.status()).toBe(200);
        const listing = (await current.json()) as {
          version: number;
          status: string;
        };
        if (listing.status === 'published') {
          const csrf = await page.request.get('/api/v1/auth/csrf', saveTimeout);
          expect(csrf.status()).toBe(200);
          const { csrfToken } = (await csrf.json()) as { csrfToken: string };
          const archived = await page.request.post(
            `/api/v1/listings/${listingId}/transitions`,
            {
              ...saveTimeout,
              data: { version: listing.version, status: 'archived' },
              headers: {
                Origin: new URL(page.url()).origin,
                'X-CSRF-Token': csrfToken,
                'Idempotency-Key': randomUUID(),
              },
            },
          );
          expect(archived.status()).toBe(201);
          expect(
            (
              await visitor.request.get(`/listings/${listingId}`, saveTimeout)
            ).status(),
          ).toBe(404);
        }
      }
    } catch (error) {
      cleanupFailure = { error };
      info.annotations.push({ type: 'cleanup', description: String(error) });
    } finally {
      await Promise.allSettled([staffContext.close(), visitorContext.close()]);
    }
  }
  if (cleanupFailure) throw cleanupFailure.error;
});

test('owner spends promotion credits on a published listing', async ({
  page,
  browser,
}, info) => {
  test.skip(
    !['chromium', 'android-chromium'].includes(info.project.name),
    'The isolated seller has two seeded published listings.',
  );
  const title =
    info.project.name === 'chromium'
      ? 'Квартира 2 комнаты'
      : 'Квартира 3 комнаты';
  resetE2eRateLimits();
  await login(page, 'seller@e2e.test');
  await page.goto(listingsPath);
  const accountListings = await page.request.get('/api/v1/listings?limit=20');
  expect(accountListings.ok()).toBe(true);
  const listing = (
    (await accountListings.json()) as {
      id: string;
      title: string;
      status: string;
    }[]
  ).find((item) => item.title === title && item.status === 'published');
  expect(listing).toBeDefined();
  const listingId = listing!.id;
  const balancePath = '/api/v1/account/promotion-credits';
  const before = await page.request.get(balancePath);
  expect(before.ok()).toBe(true);
  const { balance } = (await before.json()) as { balance: number };
  expect([10000, 9900]).toContain(balance);
  const balancePattern = (value: number) =>
    new RegExp(
      `^${value.toLocaleString('ru-RU').replace(/\s/g, '\\s')} бонусов$`,
    );
  await expect(page.getByText(balancePattern(balance))).toBeVisible(
    saveTimeout,
  );
  await page
    .getByRole('button', { name: `Действия: ${title}`, exact: true })
    .click(saveTimeout);
  await page
    .getByRole('button', { name: `Продвинуть: ${title}`, exact: true })
    .click(saveTimeout);
  const promotion = page.getByRole('dialog', {
    name: 'Продвижение объявления',
  });
  await expect(
    promotion.getByRole('link', { name: 'Тарифы и подсказки' }),
  ).toHaveAttribute('href', '/support/promotion');
  await expect(promotion.getByText(/Разово поднимет объявление/)).toBeVisible();
  await expect(
    promotion.getByText(/Крупная карточка на главной региона/),
  ).toBeVisible();
  expect(
    await promotion.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await promotion.getByRole('radio', { name: /^Выделить/ }).check();
  const activation = page.waitForResponse((response) =>
    endpoint(response, 'POST', balancePath + '/activate'),
  );
  await promotion.getByRole('button', { name: 'Списать 100 бонусов' }).click();
  const promotionResponse = await activation;
  expect(promotionResponse.status(), await promotionResponse.text()).toBe(201);
  expect(promotionResponse.request().postDataJSON()).toEqual({
    listingId,
    kind: 'highlight',
  });
  expect(promotionResponse.request().headers()['idempotency-key']).toMatch(
    /^[\da-f-]{36}$/,
  );
  expect(await promotionResponse.json()).toMatchObject({
    listingId,
    kind: 'highlight',
    balance: balance - 100,
  });
  await expect(promotion).toBeHidden();
  await expect(page.getByText(balancePattern(balance - 100))).toBeVisible();
  const confirmedBalance = await page.request.get(balancePath);
  expect(confirmedBalance.ok()).toBe(true);
  expect(await confirmedBalance.json()).toMatchObject({
    balance: balance - 100,
  });
  const visitor = await browser.newContext();
  try {
    const publicPage = await visitor.newPage();
    await publicPage.goto(`/listings/${listingId}`);
    const listingSummary = publicPage
      .getByRole('heading', { level: 1, name: title, exact: true })
      .locator('xpath=..');
    await expect(
      listingSummary.getByText('Выделено', { exact: true }),
    ).toBeVisible();
    await publicPage.goto('/support/promotion');
    await expect(
      publicPage.getByRole('heading', {
        name: 'Тарифы и продвижение',
        level: 1,
      }),
    ).toBeVisible();
    await expect(
      publicPage.getByText(/Витрина на главной.*300 бонусов/),
    ).toBeVisible();
  } finally {
    await visitor.close();
  }
});

async function captureWizardStage(page: Page, name: string) {
  if (process.env.RAUI_CAPTURE_WIZARD !== '1') return;
  const original = page.viewportSize();
  const scheme = await page.evaluate(() =>
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  const capture = async (suffix = '') => {
    await page.evaluate(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });
    await page.screenshot({
      path: test.info().outputPath(name + suffix + '.png'),
      scale: 'css',
      animations: 'disabled',
    });
    expect
      .soft(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        name + suffix,
      )
      .toBeLessThanOrEqual(1);
  };
  try {
    await page.emulateMedia({ colorScheme: 'light' });
    await capture();
    if (original) {
      await page.setViewportSize({
        ...original,
        height: test.info().project.use.isMobile ? 896 : 1010,
      });
      await capture('-wide');
      await page.setViewportSize(original);
    }
    if (test.info().project.use.isMobile && /^step[3-8]$/.test(name)) {
      await page.evaluate(() =>
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'instant',
        }),
      );
      await capture('-bottom');
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: 'instant' }),
      );
    }
    if (original && test.info().project.name === 'android-chromium') {
      for (const viewport of [
        { width: 320, height: 640 },
        { width: 768, height: 1024 },
      ]) {
        await page.setViewportSize(viewport);
        await capture('-' + viewport.width);
        if (name === 'step5') {
          const sources = page
            .locator('#listing-editor')
            .getByRole('group', { name: 'Загрузка фотографий' });
          await expect
            .soft(sources.getByText('Из галереи', { exact: true }))
            .toBeInViewport({ ratio: 1 });
          await expect
            .soft(sources.getByText('Снять фото', { exact: true }))
            .toBeInViewport({ ratio: 1 });
        }
      }
      await page.setViewportSize(original);
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    await capture('-dark');
  } finally {
    await page.emulateMedia({ colorScheme: scheme });
    if (original && page.viewportSize()?.width !== original.width)
      await page.setViewportSize(original);
  }
}

async function selectApartmentSale(form: Locator, kind = 'Вторичное жильё') {
  await expect(form.getByRole('heading', { level: 1 })).toHaveCSS(
    'outline-style',
    'none',
  );
  await captureWizardStage(form.page(), 'step1');
  await form.getByRole('button', { name: 'Продать', exact: true }).click();
  await captureWizardStage(form.page(), 'step2');
  await form.getByRole('button', { name: 'Квартира', exact: true }).click();
  await form.getByRole('button', { name: kind, exact: true }).click();
  await captureWizardStage(form.page(), 'step2-selected');
}

async function fillApartmentDetails(
  form: Locator,
  {
    address = apartmentSaleAddress,
    kind,
    savePartialAddress,
    withAdditionalStations = false,
  }: {
    address?: string;
    kind?: string;
    savePartialAddress?: (address: string) => Promise<void>;
    withAdditionalStations?: boolean;
  } = {},
) {
  const page = form.page();
  const tiles = new Map<string, number>();
  const onTile = (r: Response) => {
    if (/^https:\/\/tile\.openstreetmap\.org\//.test(r.url()))
      tiles.set(
        r.url(),
        r.status() === 200 &&
          !r.headers()['content-type']?.startsWith('image/png')
          ? 0
          : r.status(),
      );
  };
  const measureMap = process.env.RAUI_VERIFY_ADDRESS_TILES === '1';
  if (measureMap) page.on('response', onTile);
  await mockStationRoutes(form.page(), withAdditionalStations);
  await selectApartmentSale(form, kind);
  const next = form.getByRole('button', {
    name: /^(Указать адрес|К характеристикам)$/,
  });
  await next.click(saveTimeout);
  const location = form.getByRole('group', {
    name: 'Расположение',
    exact: true,
  });
  await expect(location).toBeVisible(saveTimeout);
  await captureWizardStage(form.page(), 'step3');
  await openManualAddress(form);
  await form
    .getByRole('combobox', { name: 'Регион', exact: true })
    .selectOption('moscow');
  if (savePartialAddress) {
    const partialAddress = `Москва, Тверская улица ${randomUUID()}`;
    await savePartialAddress(partialAddress);
    await expect(form.getByLabel('Адрес', { exact: true })).toHaveValue(
      partialAddress,
    );
  }
  await openManualAddress(form);
  for (const [label, value] of [
    ['Адрес', address],
    ['Населённый пункт', 'Москва'],
    ['Долгота', String(listingPoint.lon)],
    ['Широта', String(listingPoint.lat)],
  ] as const)
    await form.getByLabel(label, { exact: true }).fill(value);
  if (measureMap) {
    const map = form.locator('.leaflet-container').first();
    await map.scrollIntoViewIfNeeded();
    await expect(
      map.locator('.leaflet-marker-icon[title="Метка объекта"]'),
    ).toHaveCSS('opacity', '1', saveTimeout);
    const visibleTiles = () =>
      map.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return Array.from(
          el.querySelectorAll<HTMLImageElement>('img.leaflet-tile'),
        )
          .filter((img) => {
            const tile = img.getBoundingClientRect();
            return (
              tile.right > rect.left &&
              tile.left < rect.right &&
              tile.bottom > rect.top &&
              tile.top < rect.bottom
            );
          })
          .map((img) => {
            const b = img.getBoundingClientRect();
            return {
              url: img.src,
              ok:
                img.complete &&
                img.naturalWidth === 256 &&
                img.naturalHeight === 256 &&
                img.classList.contains('leaflet-tile-loaded'),
              center:
                b.left <= rect.left + rect.width / 2 &&
                b.right >= rect.left + rect.width / 2 &&
                b.top <= rect.top + rect.height / 2 &&
                b.bottom >= rect.top + rect.height / 2,
            };
          });
      });
    await expect
      .poll(
        async () => {
          const rows = await visibleTiles();
          return (
            rows.some((t) => t.center) &&
            rows.every(
              (t) => t.ok && t.url.includes('/16/') && tiles.get(t.url) === 200,
            )
          );
        },
        { timeout: 25000 },
      )
      .toBe(true);
    expect([...tiles.values()]).not.toContain(403);
    console.log(
      'Address tiles observed:',
      tiles.size,
      'visible PNG 200:',
      (await visibleTiles()).length,
      '403:',
      [...tiles.values()].filter((s) => s === 403).length,
    );
    await map.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await page.screenshot({
      path: test.info().outputPath('step3-map.png'),
      scale: 'css',
      animations: 'disabled',
    });
    page.off('response', onTile);
  }
  const transit = await selectTverskaya(form);
  if (withAdditionalStations) await selectAdditionalStations(transit);
  await next.click(saveTimeout);
  await expect(
    form.getByRole('heading', { name: 'Параметры квартиры', exact: true }),
  ).toBeVisible(saveTimeout);
  await expect(transit).toBeHidden();
  await expect(
    form.getByRole('group', { name: 'Характеристики объекта', exact: true }),
  ).toBeVisible(saveTimeout);
  await form.getByLabel('Площадь, м² *', { exact: true }).fill('48');
  const kitchen = await revealKitchenArea(form);
  await kitchen.fill('9');
  const twoRooms = form
    .getByRole('group', { name: 'Быстрый выбор количества комнат' })
    .getByRole('button', { name: '2', exact: true });
  await twoRooms.click();
  await expect(twoRooms).toHaveAttribute('aria-pressed', 'true');
  for (const [code, value] of Object.entries({
    floor: '5',
    floors: '12',
  }))
    await form.locator('input[name="' + code + '"]').fill(value);

  await expect(form.getByLabel('Заголовок', { exact: true })).toBeHidden();
  await expect(form.getByLabel('Цена, ₽', { exact: true })).toBeHidden();
}

async function createListingDraft(page: Page, form: Locator) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (value) => endpoint(value, 'POST', '/api/v1/listings'),
      saveTimeout,
    ),
    form
      .getByRole('button', { name: /^(К фото и видео|Перейти к фотографиям)$/ })
      .click(saveTimeout),
  ]);
  expect(response.status(), await response.text()).toBe(201);
  return response;
}

async function prepareApartmentSalePreview(
  page: Page,
  listingId: string,
  title: string,
  { price = '11000000', saleType = 'direct', withFloorPlan = false } = {},
) {
  const editor = page.locator('#listing-editor');
  const stage = (name: string) =>
    editor.getByRole('heading', { name, exact: true, level: 1 });
  const action = (name: string) =>
    editor.getByRole('button', { name, exact: true });
  const listingPath = `/api/v1/listings/${listingId}`;
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === creationPath &&
      url.searchParams.get('listing') === listingId,
    saveTimeout,
  );
  await expect(stage('Фото и видео')).toBeVisible(saveTimeout);
  await expect(editor.getByText('Шаг 5 из 8', { exact: true })).toBeVisible();
  await expect(editor.getByText(/Заполнено \d+ из \d+ разделов/)).toHaveCount(
    0,
  );
  const sections = editor.getByRole('button', { name: 'Разделы', exact: true });
  await expect(sections).toHaveAttribute('aria-expanded', 'false');
  if (test.info().project.use.isMobile) {
    await expect(
      editor
        .getByRole('group', { name: 'Загрузка фотографий' })
        .getByText('Из галереи', { exact: true }),
    ).toBeInViewport({ ratio: 1 });
  }
  await captureWizardStage(page, 'step5');
  await sections.click();
  await expect(sections).toHaveAttribute('aria-expanded', 'true');
  await expect(
    editor
      .getByRole('navigation', { name: 'Разделы объявления' })
      .getByRole('list'),
  ).toBeVisible();
  if (process.env.RAUI_CAPTURE_WIZARD === '1') {
    await page.screenshot({
      path: test.info().outputPath('step5-sections.png'),
      scale: 'css',
      animations: 'disabled',
    });
  }
  await sections.click();
  await expect(sections).toHaveAttribute('aria-expanded', 'false');
  if (test.info().project.use.isMobile) {
    const sources = editor.getByRole('group', { name: 'Загрузка фотографий' });
    await expect(
      sources.getByText('Из галереи', { exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      sources.getByText('Снять фото', { exact: true }),
    ).toBeInViewport({ ratio: 1 });
  }
  await expect(editor.getByLabel('Описание', { exact: true })).toBeHidden();
  await expect(editor.getByLabel('Цена, ₽', { exact: true })).toBeHidden();
  await uploadDraftPhotos(page, editor, listingId, {
    withFloorPlan,
    previewAvailableOnStep: false,
  });
  if (process.env.RAUI_CAPTURE_WIZARD === '1' && !withFloorPlan) {
    const orderPath = '/api/v1/media/listing/' + listingId + '/photo-order';
    const chosen = editor
      .getByRole('button', { name: 'Сделать обложкой' })
      .first();
    const [order] = await Promise.all([
      page.waitForResponse(
        (response) => endpoint(response, 'PUT', orderPath),
        saveTimeout,
      ),
      test.info().project.use.isMobile ? chosen.tap() : chosen.click(),
    ]);
    expect(order.ok()).toBe(true);
    await expect(
      page.getByText('Обложка и порядок фотографий сохранены.', {
        exact: true,
      }),
    ).toBeVisible(saveTimeout);
    await expect(chosen).toBeEnabled();
    await editor.locator('[data-cover]').first().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath('step5-gallery.png'),
      scale: 'css',
      animations: 'disabled',
      fullPage: true,
    });
  }
  await captureWizardStage(page, 'step5-loaded');
  await action('Далее к описанию').click();
  await expect(stage('Описание')).toBeFocused(saveTimeout);
  await expect(
    editor.getByLabel('Название', { exact: true }),
  ).not.toHaveAttribute('aria-invalid', 'true');
  await captureWizardStage(page, 'step6');
  if (test.info().project.use.isMobile) {
    const name = editor.getByLabel('Название', { exact: true });
    await name.tap();
    await name.blur();
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await expect(name).not.toHaveAttribute('required', '');
    await action('Назад к фото').tap();
    await expect(stage('Фото и видео')).toBeFocused(saveTimeout);
    await expect(sections).toHaveAttribute('aria-expanded', 'false');
    await action('Далее к описанию').tap();
    await expect(stage('Описание')).toBeFocused(saveTimeout);
  }
  if (process.env.RAUI_CAPTURE_WIZARD === '1' && !withFloorPlan) {
    await expect(
      editor.getByText(
        /ИИ-копирайтер|Характеристики, преимущества и условия сделки|Циан|Авито|Соцсети|^Демо$/,
      ),
    ).toHaveCount(0);
    const generate = editor.getByRole('button', {
      name: 'Сгенерировать описание',
      exact: true,
    });
    const [review] = await Promise.all([
      page.waitForResponse(
        (response) =>
          endpoint(response, 'POST', '/api/v1/listings/content-check'),
        saveTimeout,
      ),
      generate.click(),
    ]);
    expect(review.ok()).toBe(true);
    const generated = review.request().postDataJSON();
    expect(generated.title).toBe('');
    expect(generated.description).toMatch(/48/);
    await expect(editor.getByLabel('Название', { exact: true })).toHaveValue(
      generated.title,
    );
    await expect(editor.getByLabel('Описание', { exact: true })).toHaveValue(
      generated.description,
    );
    await expect(action('К цене и условиям')).toBeEnabled(saveTimeout);
    await captureWizardStage(page, 'step6-generated');
  }
  const description = 'Тестовое объявление для проверки публикации и поиска.';
  await editor.getByLabel('Название', { exact: true }).fill(title);
  await editor.getByLabel('Описание', { exact: true }).fill(description);
  const [descriptionSaved] = await Promise.all([
    page.waitForResponse(
      (response) => endpoint(response, 'PATCH', listingPath),
      saveTimeout,
    ),
    action('К цене и условиям').click(saveTimeout),
  ]);
  expect(descriptionSaved.status(), await descriptionSaved.text()).toBe(200);
  expect(descriptionSaved.request().postDataJSON()).toMatchObject({
    title,
    description,
  });
  expect(descriptionSaved.request().postDataJSON()).not.toHaveProperty('price');

  await expect(stage('Цена и условия')).toBeFocused(saveTimeout);
  const priceField = editor.getByLabel('Цена, ₽', { exact: true });
  await expect(priceField).toBeEmpty();
  await priceField.fill(price);
  await editor
    .getByRole('combobox', { name: 'Тип продажи', exact: true })
    .selectOption(saleType, saveTimeout);
  await expect(action('Предпросмотр')).toBeEnabled();
  await expect(
    editor.getByRole('heading', { level: 2, name: title, exact: true }),
  ).toBeVisible();
  await expect(priceField).toHaveValue(
    price.replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
  );
  if (price === '8200000') {
    await expect(editor.getByText(/170\s833 ₽\/м²/)).toBeVisible();
  }
  await captureWizardStage(page, 'step7');
  const [priceSaved] = await Promise.all([
    page.waitForResponse(
      (response) => endpoint(response, 'PATCH', listingPath),
      saveTimeout,
    ),
    action('Сохранить').click(saveTimeout),
  ]);
  expect(priceSaved.status(), await priceSaved.text()).toBe(200);
  const persisted = await priceSaved.json();
  expect(Number(persisted.price)).toBe(Number(price));
  expect(persisted).toMatchObject({
    id: listingId,
    title,
    description,
    terms: { saleType },
    status: 'draft',
  });
  const preview = await openDraftPreview(page, editor);
  await expect(page.getByText('Шаг 8 из 8', { exact: true })).toBeVisible();
  await captureWizardStage(page, 'step8');
  return { editor, preview };
}

test('opens the photo stage before pricing and publishes an apartment in a new building', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150000);
  await login(
    page,
    scenarioAgentEmail(info.project.name, 'new_build-sale'),
    'Кабинет риелтора',
  );
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  await fillApartmentDetails(form, { kind: 'Новостройка' });
  const response = await createListingDraft(page, form);
  const body = response.request().postDataJSON();
  expect(body).toMatchObject({
    dealType: 'sale',
    property: {
      category: 'new_build',
      attributes: { metro: apartmentSaleMetro },
    },
  });
  expect(body).not.toHaveProperty('price');
  const { id } = (await response.json()) as { id: string };
  const title =
    info.project.name === 'ios-webkit'
      ? 'Светлая квартира на Тверской'
      : 'Двухкомнатная квартира на Тверской';
  const { editor, preview } = await prepareApartmentSalePreview(
    page,
    id,
    title,
    {
      withFloorPlan: true,
    },
  );
  await page
    .getByRole('button', { name: 'Сохранить в черновики', exact: true })
    .click();
  await expect(
    page.getByText(/Черновик сохранён. Продолжить заполнение/),
  ).toBeVisible();
  resetE2eRateLimits();
  await page.goto(listingsPath);
  await filterOwnerListings(page, title, 'sale');
  const savedDraft = page.waitForResponse(
    (value) => endpoint(value, 'GET', `/api/v1/listings/${id}`),
    saveTimeout,
  );
  await savedDrafts(page)
    .getByRole('button', { name: `Продолжить: ${title}`, exact: true })
    .click(saveTimeout);
  const reopened = await savedDraft;
  expect(reopened.ok()).toBe(true);
  expect(await reopened.json()).toMatchObject({ id, title, status: 'draft' });
  await expect(
    editor.getByRole('textbox', { name: 'Цена, ₽', exact: true }),
  ).toHaveValue(/^11 000 000(?:,00)?$/);
  const next = editor
    .locator('[data-editor-bar]')
    .getByRole('button', { name: 'К публикации', exact: true });
  await expect(next).toBeEnabled();
  const updatedCopy =
    'Продаётся двухкомнатная квартира в новостройке. Окна выходят во двор.';
  await editor
    .getByRole('textbox', { name: 'Описание', exact: true })
    .fill(updatedCopy);
  await expect(next).toBeHidden();
  const [updated] = await Promise.all([
    page.waitForResponse(
      (r) => endpoint(r, 'PATCH', '/api/v1/listings/' + id),
      saveTimeout,
    ),
    editor
      .getByRole('button', { name: 'Сохранить изменения', exact: true })
      .click(),
  ]);
  expect(updated.status()).toBe(200);
  expect(await updated.json()).toMatchObject({
    id,
    status: 'draft',
    description: updatedCopy,
  });
  await expect(next).toBeEnabled();
  if (info.project.use.hasTouch) {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectServerPhotos(
      editor.getByRole('img', { name: 'Обложка объявления', exact: true }),
      1,
    );
    const contacts = editor.getByRole('region', {
      name: 'Контакты объявления',
    });
    await contacts.evaluate((el) =>
      el.scrollIntoView({ block: 'start', behavior: 'instant' }),
    );
    await expect(contacts.getByRole('checkbox').first()).toHaveCSS(
      'accent-color',
      'rgb(20, 93, 182)',
    );
    await page.screenshot({
      path: info.outputPath('draft-contacts.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await editor
      .getByRole('complementary', { name: 'Живой предпросмотр' })
      .evaluate((el) =>
        el.scrollIntoView({ block: 'start', behavior: 'instant' }),
      );
    await expect(next).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: info.outputPath('draft-ready.png'),
      scale: 'css',
      animations: 'disabled',
    });
    const live = editor.getByRole('complementary', {
      name: 'Живой предпросмотр',
    });
    await live.getByRole('button', { name: 'Редактировать название' }).tap();
    const inline = live.getByRole('textbox', {
      name: 'Название в предпросмотре',
    });
    await expect(inline).toBeFocused();
    // Simulate the smaller space available above a mobile keyboard.
    await page.setViewportSize({ width: 390, height: 368 });
    await expect
      .poll(() =>
        inline.evaluate((field) => {
          const bounds = field.getBoundingClientRect();
          const bar = document
            .querySelector('[data-editor-bar]')!
            .getBoundingClientRect();
          return (
            bounds.top >= 0 &&
            bounds.bottom + 8 <= Math.min(innerHeight, bar.top)
          );
        }),
      )
      .toBe(true);
    await page.screenshot({
      path: info.outputPath('draft-inline-short.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await inline.press('Escape');
    await page.setViewportSize({ width: 390, height: 700 });
    await page.evaluate(() =>
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: 'instant',
      }),
    );
    await expect(next).toBeInViewport({ ratio: 1 });
    expect(
      await editor.evaluate(
        (el) => window.innerHeight - el.getBoundingClientRect().bottom,
      ),
    ).toBeLessThan(104);
    await page.screenshot({
      path: info.outputPath('draft-bottom.png'),
      scale: 'css',
      animations: 'disabled',
    });
  }
  await next.click();
  await expect(
    page.getByRole('heading', { name: 'Предпросмотр объявления', exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText('11 000 000 ₽', { exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByRole('img', { name: 'Фото в предпросмотре' }),
  ).toHaveCount(5);
  const submit = page.getByRole('button', {
    name: 'Отправить на модерацию',
    exact: true,
  });
  await expect(submit).toBeEnabled();
  if (info.project.use.hasTouch) {
    await expect(submit).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: info.outputPath('draft-submit.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(submit).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath('draft-submit-320.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await page.emulateMedia({ colorScheme: 'light' });
  }
  const guest = await browser.newContext();
  const staff = await browser.newContext();
  const publicPath = `/listings/${id}`;
  try {
    const visitor = await guest.newPage();
    expect((await visitor.request.get(publicPath)).status()).toBe(404);
    await submitReviewedDraft(page, editor, id);
    expect((await visitor.request.get(publicPath)).status()).toBe(404);
    resetE2eRateLimits();
    await approveListing(await staff.newPage(), id, title);
    expect((await visitor.goto(publicPath))?.status()).toBe(200);
    await expect(
      visitor.getByRole('heading', { name: title, level: 1, exact: true }),
    ).toBeVisible();
    await expect(
      visitor.getByRole('img', { name: /^Планировка объекта .*— .+/ }),
    ).toBeVisible();
    const listing = await visitor.request.get(`/api/v1/listings/${id}/public`);
    expect(listing.ok()).toBe(true);
    expect(await listing.json()).toMatchObject({
      property: {
        category_code: 'new_build',
        attributes: {
          metro: apartmentSaleMetro,
          metro_walk_minutes: tverskayaRoute.walkMinutes,
          metro_transit_minutes: tverskayaRoute.transitMinutes,
        },
      },
    });
    const searchPath =
      '/search?' +
      new URLSearchParams({
        definition: JSON.stringify({
          q: title,
          category: 'new_build',
          dealType: 'sale',
        }),
      });
    await expect(async () => {
      await visitor.goto(searchPath);
      const result = searchResult(visitor, publicPath, title);
      await expect(result).toBeVisible({ timeout: 2000 });
      await expect(result).toHaveAttribute(
        'href',
        new RegExp(`^${publicPath}(?:\\?|$)`),
        {
          timeout: 2000,
        },
      );
    }).toPass({ timeout: 20000 });
  } finally {
    await staff.close();
    await guest.close();
  }
});

test('owner keeps ten saved drafts and can replace one after reaching the cap', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150000);
  const email = `draft-limit-${info.project.name}@e2e.test`;
  await login(page, email);
  const drafts = '/api/v1/account/listing-drafts';
  const quotaPath = '/api/v1/account/publication-quota';
  const initialQuota = await page.request.get(quotaPath);
  expect(initialQuota.status()).toBe(200);
  const quota = await initialQuota.json();
  const csrf = await page.request.get('/api/v1/auth/csrf');
  expect(csrf.status()).toBe(200);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const firstTitle = 'Черновик с адресом 1';
  let firstId = '';
  for (let number = 1; number <= 9; number++) {
    const id = randomUUID();
    if (number === 1) firstId = id;
    const saved = await page.request.put(drafts + '/' + id, {
      headers: {
        Origin: new URL(page.url()).origin,
        'X-CSRF-Token': csrfToken,
      },
      data: {
        version: 0,
        form: {
          step: 1,
          category: 'secondary',
          deal: 'sale',
          region: 'moscow',
          organizationId: '',
          locality: 'Москва',
          address: `Москва, Тестовая улица, ${number}`,
          longitude: '',
          latitude: '',
          attributes: {},
          title: `Черновик с адресом ${number}`,
          price: '',
          terms: {},
        },
      },
    });
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toMatchObject({ id, version: 1 });
  }
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  await fillApartmentDetails(form);
  const created = await createListingDraft(page, form);
  const { id: listingId } = (await created.json()) as { id: string };
  await expect(
    page
      .locator('#listing-editor')
      .getByRole('heading', { name: 'Фото и видео', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Создать ещё объявление', exact: true })
    .click();
  await expect(page).toHaveURL(/\/account\/listings\/new$/);
  const rejected = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.startsWith(drafts + '/') &&
      response.status() === 409,
  );
  await selectApartmentSale(form);
  const next = form.getByRole('button', { name: 'Указать адрес', exact: true });
  await next.click();
  expect(await (await rejected).json()).toMatchObject({
    code: 'LISTING_DRAFT_LIMIT_EXCEEDED',
    limit: 10,
  });
  await expect(form.getByRole('alert')).toContainText(
    'Можно сохранить до 10 объектов.',
  );
  const atLimit = await page.request.get(drafts);
  expect(atLimit.status()).toBe(200);
  expect(await atLimit.json()).toHaveLength(9);

  const anotherSession = await browser.newContext();
  try {
    const anotherPage = await anotherSession.newPage();
    await login(anotherPage, email);
    await anotherPage.goto(`${listingsPath}?status=draft`);
    await savedDrafts(anotherPage)
      .getByRole('button', {
        name: `Продолжить: ${apartmentSaleAddress}`,
        exact: true,
      })
      .click();
    const restored = anotherPage.locator('#listing-editor');
    await expect(
      restored.getByLabel('Добавить фотографию', { exact: true }),
    ).toBeVisible();
    await restored
      .locator('summary')
      .filter({ hasText: 'Статус и управление' })
      .click();
    await expect(
      restored.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    anotherPage.once('dialog', (dialog) => dialog.accept());
    const removing = anotherPage.waitForResponse((response) =>
      endpoint(response, 'DELETE', drafts + '/' + firstId),
    );
    await savedDrafts(anotherPage)
      .getByRole('button', { name: `Действия: ${firstTitle}`, exact: true })
      .click();
    await anotherPage
      .getByRole('dialog', { name: `Действия: ${firstTitle}`, exact: true })
      .getByRole('button', { name: `Удалить черновик: ${firstTitle}` })
      .click();
    expect((await removing).status()).toBe(204);
  } finally {
    await anotherSession.close();
  }
  const retrying = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.startsWith(drafts + '/') &&
      response.status() === 200,
  );
  await next.click();
  const replacement = (await (await retrying).json()) as { id: string };
  await expect(form.getByLabel('Адрес', { exact: true })).toBeVisible();
  const remaining = await page.request.get(drafts);
  expect(remaining.status()).toBe(200);
  const remainingIds = ((await remaining.json()) as { id: string }[]).map(
    ({ id }) => id,
  );
  expect(remainingIds).toHaveLength(9);
  expect(remainingIds).toContain(replacement.id);
  expect(remainingIds).not.toContain(firstId);
  const current = await page.request.get('/api/v1/listings/' + listingId);
  expect(current.status()).toBe(200);
  expect(await current.json()).toMatchObject({
    id: listingId,
    status: 'draft',
  });
  const finalQuota = await page.request.get(quotaPath);
  expect(finalQuota.status()).toBe(200);
  expect(await finalQuota.json()).toEqual(quota);
});

test('agency creates its first organization and publishes a listing after moderation', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(360000);
  await login(
    page,
    `agency-${info.project.name}@e2e.test`,
    'Кабинет агентства',
  );
  const agencyName = `Агентство ${randomUUID()}`;
  await page
    .getByRole('button', { name: 'Создать агентство', exact: true })
    .click();
  const agencyForm = page
    .locator('form')
    .filter({ has: page.getByLabel('Название агентства') });
  await agencyForm.getByLabel('Название агентства').fill(agencyName);
  const creating = page.waitForResponse((response) =>
    endpoint(response, 'POST', '/api/v1/organizations'),
  );
  await agencyForm.getByRole('button', { name: 'Создать агентство' }).click();
  const created = await creating;
  expect(created.status()).toBe(201);
  const { id: agencyId } = (await created.json()) as { id: string };
  await page.getByRole('link', { name: 'Перейти к подаче объявления' }).click();
  await expect(page).toHaveURL(/\/account\/listings\/new(?:\?|$)/);
  expect(new URL(page.url()).searchParams.get('agency')).toBe(agencyId);
  const form = page.locator('form.listing-wizard');
  await fillApartmentDetails(form);
  await expect(form.getByLabel('От чьего имени')).toHaveCount(0);
  await expect(form.getByText(`Агентство: ${agencyName}`)).toHaveCount(0);
  const title = `Квартира с ремонтом ${titleLocation()}`;
  const saved = await createListingDraft(page, form);
  const draft = (await saved.json()) as { id: string; organization_id: string };
  expect(draft.organization_id).toBe(agencyId);
  const { editor } = await prepareApartmentSalePreview(page, draft.id, title);
  const visitorContext = await browser.newContext();
  const staffContext = await browser.newContext();
  const agentContext = await browser.newContext();
  try {
    const agent = await agentContext.newPage();
    await login(
      agent,
      `agent-${info.project.name}@e2e.test`,
      'Кабинет риелтора',
    );
    const privatePath = `/api/v1/listings/${draft.id}`;
    expect((await agent.request.get(privatePath)).status()).toBe(403);
    const management = await page.context().newPage();
    try {
      await management.goto('/account?section=team');
      const agency = management
        .locator('#agencies')
        .getByRole('combobox', { name: /^(Агентство|Организация)/ });
      await agency.selectOption(agencyId);
      const members = management.getByRole('region', {
        name: 'Сотрудники агентства',
      });
      await members
        .getByLabel('Email сотрудника')
        .fill(`agent-${info.project.name}@e2e.test`);
      await members
        .getByRole('button', { name: 'Отправить приглашение' })
        .click();
      await expect(
        members.getByRole('button', { name: /^Отозвать/ }),
      ).toBeVisible();
      expect((await agent.request.get(privatePath)).status()).toBe(403);
      await agent.goto(
        await invitationLink(`agent-${info.project.name}@e2e.test`, agencyName),
      );
      await agent
        .getByRole('button', { name: 'Принять приглашение', exact: true })
        .click();
      await expect(agent.getByText('Приглашение принято.')).toBeVisible();
      await management.reload();
      await agency.selectOption(agencyId);
      await expect(
        members.getByRole('button', { name: 'Отключить доступ' }),
      ).toBeVisible();
      await agent.goto('/account/listings');
      await expect(
        agent.getByRole('button', { name: title, exact: true }),
      ).toBeVisible();
      expect((await agent.request.get(privatePath)).status()).toBe(200);
      await members.getByRole('button', { name: 'Отключить доступ' }).click();
      await members.getByRole('tab', { name: /Бывшие/ }).click();
      await expect(
        members.getByRole('button', { name: 'Пригласить снова' }),
      ).toBeVisible();
      expect((await agent.request.get(privatePath)).status()).toBe(403);
    } finally {
      await management.close();
    }
    const visitor = await visitorContext.newPage();
    const listingPath = `/listings/${draft.id}`;
    expect((await visitor.request.get(listingPath)).status()).toBe(404);
    await submitReviewedDraft(page, editor, draft.id);
    expect((await visitor.request.get(listingPath)).status()).toBe(404);
    await approveListing(await staffContext.newPage(), draft.id, title);
    expect((await visitor.goto(listingPath))?.status()).toBe(200);
    await expect(
      visitor.getByRole('heading', { name: title, exact: true }),
    ).toBeVisible();
    await checkProfessionalImage(page, visitor, draft.id, {
      id: agencyId,
      name: agencyName,
    });
    const searchPath =
      '/search?' +
      new URLSearchParams({
        definition: JSON.stringify({
          q: title,
          category: 'secondary',
          dealType: 'sale',
        }),
      });
    await expect(async () => {
      await visitor.goto(searchPath);
      await expect(searchResult(visitor, listingPath, title)).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 20000 });
  } finally {
    await agentContext.close();
    await staffContext.close();
    await visitorContext.close();
  }
});
async function filterOwnerListings(
  page: Page,
  query: string,
  deal: 'sale' | 'rent',
  status: 'draft' | 'published' = 'draft',
) {
  const filters = page.getByRole('form', { name: 'Фильтры моих объявлений' });
  const searchBar = page.getByRole('form', {
    name: 'Поиск по моим объявлениям',
  });
  await expect(searchBar.or(filters)).toBeVisible();
  if (await searchBar.isVisible()) {
    await page.getByRole('button', { name: /^Фильтры(?:\s|$)/u }).click();
    const drawer = page.getByRole('dialog', { name: 'Фильтры объявлений' });
    await drawer.getByRole('searchbox').fill(query);
    await drawer.getByLabel('Фильтр по сделке').selectOption(deal);
    await drawer.getByLabel('Фильтр по статусу').selectOption(status);
    await drawer.getByRole('button', { name: 'Найти объявления' }).click();
    await expect(drawer).toBeHidden();
    return;
  }
  const search = filters.getByRole('searchbox');
  await expect(search).toBeVisible();
  const exactStatus = filters.getByText('Точный статус', { exact: true });
  if (await exactStatus.isVisible()) {
    const dealToggle = page
      .getByRole('region', { name: 'Объявления по статусу' })
      .getByRole('button', {
        name:
          deal === 'sale'
            ? /^Продажа(?:\s+[\d\s]+)?$/u
            : /^Аренда(?:\s+[\d\s]+)?$/u,
      });
    if ((await dealToggle.getAttribute('aria-pressed')) !== 'true') {
      await dealToggle.click();
      await expect(dealToggle).toHaveAttribute('aria-pressed', 'true');
    }
    if (!(await filters.getByLabel('Фильтр по статусу').isVisible())) {
      await exactStatus.click();
    }
  } else {
    await filters.getByLabel('Фильтр по сделке').selectOption(deal);
  }
  await search.fill(query);
  await filters.getByLabel('Фильтр по статусу').selectOption(status);
  await filters.getByRole('button', { name: 'Найти объявления' }).click();
}

function savedDrafts(page: Page) {
  const name = 'Черновики';
  return page
    .getByRole('list', { name, exact: true })
    .or(page.getByRole('table', { name, exact: true }));
}

for (const committed of [false, true]) {
  test(`seller resumes one draft after losing the transition to photos ${committed ? 'after' : 'before'} the server saves the listing`, async ({
    page,
  }, info) => {
    test.setTimeout(90000);
    await login(
      page,
      scenarioAgentEmail(
        info.project.name,
        committed ? 'retry-after' : 'retry-before',
      ),
      'Кабинет риелтора',
    );
    await openListingCreation(page);
    const form = page.locator('form.listing-wizard');
    const address = `${apartmentSaleAddress}, тест ${randomUUID()}`;
    await fillApartmentDetails(form, { address });
    await expect(form.locator('time')).toBeVisible();
    let formDraftId: string | undefined;
    let listingId: string | undefined;
    const route = '**/api/v1/listings';
    await page.route(route, async (request) => {
      if (request.request().method() !== 'POST') return request.continue();
      const payload = request.request().postDataJSON();
      formDraftId = payload.formDraft.id;
      expect(formDraftId).toBeTruthy();
      expect(payload).not.toHaveProperty('title');
      expect(payload).not.toHaveProperty('price');
      if (committed) {
        const response = await request.fetch();
        expect(response.status()).toBe(201);
        listingId = (await response.json()).id;
      }
      await request.abort('failed');
    });
    await form
      .getByRole('button', { name: 'Перейти к фотографиям', exact: true })
      .click();
    await expect(form.getByRole('alert')).toBeVisible();
    await page.unroute(route);
    await page.goto(listingsPath);
    await filterOwnerListings(page, address, 'sale');
    const table = savedDrafts(page);
    if (committed) {
      await table
        .getByRole('button', { name: `Продолжить: ${address}`, exact: true })
        .click();
    } else {
      await table.getByRole('link', { name: /Продолжить:/ }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === creationPath &&
          url.searchParams.get('draft') === formDraftId,
      );
      await expect(
        form.getByLabel('Площадь, м² *', { exact: true }),
      ).toHaveValue('48');
      await expect(form.getByLabel(/Площадь кухни, м²/)).toHaveValue('9');
      const response = await createListingDraft(page, form);
      expect(response.request().postDataJSON()).toMatchObject({
        formDraft: { id: formDraftId },
      });
      listingId = (await response.json()).id;
    }
    const editor = page.locator('#listing-editor');
    if (committed) {
      await editor
        .locator('summary')
        .filter({ hasText: 'Статус и управление' })
        .click();
    }
    await expect(
      editor.getByText('Статус: Черновик', { exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByLabel('Добавить фотографию', { exact: true }),
    ).toBeVisible();
    const search = new URLSearchParams({ q: address });
    const listings = await page.request.get('/api/v1/listings?' + search);
    expect(listings.ok()).toBe(true);
    expect(await listings.json()).toMatchObject([
      { id: listingId, address, status: 'draft' },
    ]);
    const partial = await page.request.get(
      '/api/v1/account/listing-drafts/page?' + search,
    );
    expect(partial.ok()).toBe(true);
    expect((await partial.json()).items).toEqual([]);
  });
}

test('one click continues the same apartment draft during address autosave', async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await login(page, `agent-${info.project.name}@e2e.test`, 'Кабинет риелтора');
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  await selectApartmentSale(form);
  await form.getByRole('button', { name: 'Указать адрес' }).click();
  await openManualAddress(form);
  const address = 'Москва, Тверская улица, 19';
  const draftRoute = /\/api\/v1\/account\/listing-drafts\/[a-f0-9-]+$/;
  const isAddressAutosave = (request: Request) => {
    if (request.method() !== 'PUT' || !draftRoute.test(request.url()))
      return false;
    const saved = request.postDataJSON()?.form;
    return (
      saved?.step === 1 &&
      saved.address === address &&
      saved.locality === 'Москва' &&
      String(saved.longitude) === String(listingPoint.lon) &&
      String(saved.latitude) === String(listingPoint.lat)
    );
  };
  let releaseAutosave!: () => void;
  const autosaveGate = new Promise<void>(
    (resolve) => (releaseAutosave = resolve),
  );
  let intercepted = false;
  await page.route(draftRoute, async (route) => {
    if (intercepted || !isAddressAutosave(route.request()))
      return route.continue();
    intercepted = true;
    const response = await route.fetch();
    await autosaveGate;
    await route.fulfill({ response });
  });
  let draftPath: string | undefined;
  try {
    const autosave = page.waitForRequest(isAddressAutosave, saveTimeout);
    for (const [label, value] of [
      ['Адрес', address],
      ['Населённый пункт', 'Москва'],
      ['Долгота', String(listingPoint.lon)],
      ['Широта', String(listingPoint.lat)],
    ] as const)
      await form.getByLabel(label, { exact: true }).fill(value);
    const saving = await autosave;
    const path = new URL(saving.url()).pathname;
    draftPath = path;
    const advance = form.getByRole('button', { name: 'К характеристикам' });
    await expect(advance).toBeEnabled({ timeout: 3000 });
    const nextSaved = page.waitForResponse(
      (response) =>
        endpoint(response, 'PUT', path) &&
        response.request().postDataJSON()?.form?.step === 2,
      saveTimeout,
    );
    await advance.click();
    await expect(
      form.getByRole('heading', { name: 'Где находится объект?' }),
    ).toBeVisible();
    releaseAutosave();
    const confirmation = await nextSaved;
    expect(confirmation.status()).toBe(200);
    expect(await confirmation.json()).toMatchObject({
      id: path.split('/').at(-1),
      version: saving.postDataJSON().version + 2,
      form: { address, step: 2 },
    });
    await expect(
      form.getByRole('heading', { name: 'Параметры квартиры', exact: true }),
    ).toBeVisible();
  } finally {
    releaseAutosave();
    if (!page.isClosed()) {
      await page.unrouteAll({ behavior: 'wait' });
      if (draftPath) {
        const current = await page.request.get(draftPath);
        if (current.ok()) {
          const { version } = await current.json();
          await page.request.delete(draftPath, { data: { version } });
        }
      }
    }
  }
});

test('gallery overflow preselects free slots and sends the HEIC original for conversion', async ({
  page,
  browserName,
}, info) => {
  test.setTimeout(220000);
  await login(page, `agent-${info.project.name}@e2e.test`, 'Кабинет риелтора');
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  const address = 'Москва, Лесная улица, 24';
  await fillApartmentDetails(form, { address });
  const created = await createListingDraft(page, form);
  const { id } = (await created.json()) as { id: string };
  const draftPath = '/api/v1/listings/' + id;
  const photos = async () => {
    const res = await page.request.get('/api/v1/media/listing/' + id);
    expect(res.ok()).toBe(true);
    return (await res.json()) as { id: string; state: string }[];
  };
  try {
    await page.goto(listingsPath);
    await filterOwnerListings(page, address, 'sale');
    await savedDrafts(page)
      .getByRole('button', { name: `Продолжить: ${address}` })
      .click();
    const editor = page.locator('#listing-editor');
    const picker = editor.getByLabel('Добавить фотографию', { exact: true });
    const choice = editor.locator('[data-photo-choice]');
    const bar = editor.locator('[data-editor-bar]');
    const originals = await interiorJpegs(page);
    const jpegs = originals.map((b, i) => ({
      name: String(124071 + i) + '.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(b, 'base64'),
    }));
    await picker.setInputFiles(jpegs.slice(7));
    await expect(bar).toContainText('Фото 14/21', { timeout: 85000 });
    await expect(picker).toBeEnabled({ timeout: 15000 });
    await expect(choice).toHaveCount(0);
    // The upload counter alone cannot prove a cover is usable.
    const uploadSize = page.viewportSize()!;
    if (info.project.use.hasTouch) {
      await page.setViewportSize({ width: 390, height: 700 });
      await page.emulateMedia({ colorScheme: 'dark' });
    }
    await expect(bar.getByLabel('Фото 14/21 — готово')).toBeVisible({
      timeout: 45000,
    });
    const live = editor.getByRole('complementary', {
      name: 'Живой предпросмотр',
    });
    await bar
      .getByRole('button', { name: 'Предпросмотр', exact: true })
      .click();
    await expectServerPhotos(
      live.getByRole('img', { name: 'Обложка объявления' }),
      1,
    );
    await expect(
      bar.getByRole('button', { name: 'К описанию', exact: true }),
    ).toBeEnabled();
    await live.evaluate((el) =>
      el.scrollIntoView({ block: 'start', behavior: 'instant' }),
    );
    await page.screenshot({
      path: info.outputPath('draft-cover-14.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await bar.getByRole('button', { name: 'Фото 14/21', exact: true }).click();
    await expect(
      editor.locator('[data-listing-section="photos"]'),
    ).toBeFocused();
    const firstPhoto = editor
      .locator('[data-cover=true] img[alt="Фотография объекта"]')
      .first();
    await expectServerPhotos(firstPhoto, 1);
    await firstPhoto.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await page.screenshot({
      path: info.outputPath('draft-photos-14.png'),
      scale: 'css',
      animations: 'disabled',
    });
    const makeCover = editor
      .getByRole('button', { name: 'Сделать обложкой', exact: true })
      .first();
    const secondPhoto = (await photos())[1]!;
    // Choosing a cover must also work after editing a field on the same step.
    const unsavedTour = editor.locator('input[name="virtualTourUrl"]');
    const closedMedia = editor.locator(
      '[data-card="Видео и 3D-тур"]:not([open]) > summary',
    );
    if (await closedMedia.count()) await closedMedia.click();
    const beforeTour = await unsavedTour.inputValue();
    const tour = 'https://example.org/tour/unsaved';
    await unsavedTour.fill(tour);
    await unsavedTour.blur();
    await makeCover.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expect(makeCover).toBeVisible();
    await expect(makeCover).toBeEnabled();
    if (info.project.use.hasTouch) {
      const touchTarget = await makeCover.boundingBox();
      expect(touchTarget?.width).toBeGreaterThanOrEqual(44);
      expect(touchTarget?.height).toBeGreaterThanOrEqual(44);
      await makeCover.tap();
    } else {
      // Desktop controls are interactive only when the photo itself is hovered.
      await editor.locator('li[data-pos="1"]').hover();
      await makeCover.click();
    }
    await expect.poll(async () => (await photos())[0]?.id).toBe(secondPhoto.id);
    const savedCover = new URL(
      '/api/v1/media/' + secondPhoto.id + '/small',
      page.url(),
    ).href;
    const savedThumb = new URL(
      '/api/v1/media/' + secondPhoto.id + '/thumb',
      page.url(),
    ).href;
    await expect(firstPhoto).toHaveJSProperty('src', savedThumb);
    await firstPhoto.scrollIntoViewIfNeeded();
    await expect(firstPhoto).toHaveJSProperty('naturalWidth', 240);
    await expect(unsavedTour).toHaveValue(tour);
    await unsavedTour.fill(beforeTour);
    await expect(
      live.getByRole('img', { name: 'Обложка объявления' }),
    ).toHaveJSProperty('src', savedCover);
    await expect(picker).toBeEnabled(saveTimeout);
    // The upload endpoint can return a successful receipt for an existing photo.
    // A retry must not add another tile or obscure the saved cover.
    await picker.setInputFiles([jpegs[7]!]);
    await expect(
      editor.getByRole('region', { name: 'Выбранные файлы' }),
    ).toContainText('Добавлено фото: 0. Пропущено повторов: 1.', saveTimeout);
    await expect(picker).toBeEnabled(saveTimeout);
    await expect(bar.getByLabel('Фото 14/21 — готово')).toBeVisible();
    expect(await photos()).toHaveLength(14);
    await expectServerPhotos(firstPhoto, 1);
    await expect(firstPhoto).toHaveJSProperty('src', savedThumb);
    if (info.project.use.hasTouch) {
      await page.setViewportSize(uploadSize);
      await page.emulateMedia({ colorScheme: 'light' });
    }
    const heic = readFileSync('../api/src/test-helpers/listing-photo.heic');
    const chosen = [
      { name: '122933.heic', mimeType: 'image/heic', buffer: heic },
      ...jpegs.slice(0, 7),
    ];
    const originalSize = page.viewportSize()!;
    const press = async (locator: Locator) =>
      info.project.use.hasTouch ? locator.tap() : locator.click();
    if (info.project.use.hasTouch) {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        picker.tap(),
      ]);
      await chooser.setFiles(chosen);
    } else await picker.setInputFiles(chosen);
    await expect(choice).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(choice.getByText('Выбрано 7 из 8')).toBeVisible();
    await expect(choice.getByRole('checkbox', { checked: true })).toHaveCount(
      7,
    );
    await expect(
      choice.getByRole('img', { name: 'HEIC, превью после обработки' }),
    ).toBeVisible();
    const previews = choice.locator('img[data-ready=true]');
    await expect(previews).toHaveCount(7, { timeout: 15000 });
    expect(
      await previews.evaluateAll((images) =>
        images.every(
          (img) =>
            img instanceof HTMLImageElement &&
            img.naturalWidth >= 700 &&
            getComputedStyle(img).objectFit === 'cover',
        ),
      ),
    ).toBe(true);
    const add = choice.getByRole('button', { name: 'Добавить выбранные (7)' });
    await expect(picker).toBeHidden();
    await expect(editor.getByLabel('Снять фото', { exact: true })).toBeHidden();
    await expect(add).toBeEnabled();
    await expect(add).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(add).toHaveCSS('background-color', 'rgb(20, 93, 182)');
    const last = choice.getByText('124077.jpg', { exact: true });
    const first = choice.getByText('122933.heic', { exact: true });
    for (const size of [
      { width: 320, height: 650 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      await first.evaluate((el) =>
        el.scrollIntoView({ block: 'nearest', behavior: 'instant' }),
      );
      await choice.evaluate((el) =>
        el.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      await expect(first).toBeInViewport({ ratio: 1 });
      await expect(add).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath('photo-picker-' + size.width + '.png'),
        scale: 'css',
      });
      await last.evaluate((el) =>
        el.scrollIntoView({ block: 'nearest', behavior: 'instant' }),
      );
      await expect(last).toBeInViewport({ ratio: 1 });
      expect(
        await last.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el
            .closest('label')!
            .contains(
              document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2,
              ),
            );
        }),
      ).toBe(true);
      await expect(add).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: info.outputPath('photo-picker-end-' + size.width + '.png'),
        scale: 'css',
      });
    }
    await page.setViewportSize(originalSize);
    const boxes = choice.getByRole('checkbox');
    await press(boxes.nth(6));
    await press(boxes.nth(7));
    await expect(boxes.nth(6)).not.toBeChecked();
    expect((await photos()).length).toBe(14);
    // WebKit may omit binary bodies from postDataBuffer(). Capture a copy of
    // the bytes passed to the real fetch, keyed by the same POST's idempotency key.
    const observed =
      browserName === 'webkit'
        ? await page.evaluateHandle(() => {
            const uploads = new Map<string, Uint8Array>();
            const original = window.fetch;
            window.fetch = (input, init) => {
              if (
                input === '/api/v1/media' &&
                init?.method === 'POST' &&
                init.body instanceof Uint8Array
              ) {
                const key = new Headers(init.headers).get('idempotency-key');
                if (key) uploads.set(key, Uint8Array.from(init.body));
              }
              return original.call(window, input, init);
            };
            return {
              uploads,
              restore: () => {
                window.fetch = original;
                uploads.clear();
              },
            };
          })
        : undefined;
    const readUpload = async (response: Response) => {
      const request = response.request();
      let bytes = request.postDataBuffer();
      if (!bytes?.length && observed) {
        const key = request.headers()['idempotency-key'];
        if (!key) throw new Error('Missing media upload key');
        const raw = await observed.evaluate(({ uploads }, key) => {
          const body = uploads.get(key);
          if (!body) throw new Error('No matching media upload');
          return Array.from(body);
        }, key);
        bytes = Buffer.from(raw);
      }
      // Only the first line is JSON. Preserve all subsequent binary bytes.
      const lf = bytes?.indexOf(0x0a) ?? -1;
      if (!bytes || lf < 1) throw new Error('Missing upload metadata line');
      const metadata = JSON.parse(bytes.toString('utf8', 0, lf)) as {
        filename: string;
        listingId: string;
        mime: string;
      };
      return { metadata, payload: bytes.subarray(lf + 1) };
    };
    let uploaded: string;
    try {
      const [response] = await Promise.all([
        page.waitForResponse(
          async (response) =>
            endpoint(response, 'POST', '/api/v1/media') &&
            (await readUpload(response)).metadata.filename === chosen[0]!.name,
        ),
        press(add),
      ]);
      expect(response.request().headers()['content-type']).toBe(
        'application/octet-stream',
      );
      const { metadata, payload } = await readUpload(response);
      expect(metadata.listingId).toBe(id);
      expect(metadata.mime).toBe('image/heic');
      expect(payload.equals(heic)).toBe(true);
      expect(response.status()).toBe(201);
      uploaded = (await response.json()).id;
    } finally {
      if (observed) {
        await observed.evaluate(({ restore }) => restore());
        await observed.dispose();
      }
    }
    await expect(choice).toHaveCount(0);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('Фото 21/21', { timeout: 65000 });
    await expect
      .poll(
        async () => (await photos()).filter((p) => p.state === 'ready').length,
        { timeout: 45000 },
      )
      .toBe(21);
    await expect(picker).toBeDisabled();
    const heicThumb = `/api/v1/media/${uploaded}/thumb`;
    const decoded = editor.locator(
      `img[alt="Фотография объекта"][src$="${heicThumb}"]`,
    );
    await expectServerPhotos(decoded, 1);
    await expect(decoded).toHaveJSProperty(
      'src',
      new URL(heicThumb, page.url()).href,
    );
    await expect(decoded).toHaveJSProperty('naturalWidth', 240);
    await page.screenshot({
      path: info.outputPath('photo-heic-ready.png'),
      scale: 'css',
    });
    await press(
      editor.getByRole('button', { name: 'Удалить фото', exact: true }).last(),
    );
    await expect(bar).toContainText('Фото 20/21');
    await expect(picker).toBeEnabled();

    // Reopen the same draft without any local file previews or unsaved edits.
    await page.goto(listingsPath);
    await filterOwnerListings(page, address, 'sale');
    await savedDrafts(page)
      .getByRole('button', { name: `Продолжить: ${address}` })
      .click();
    await expect(bar).toContainText('Фото 20/21', saveTimeout);
    const title = editor.getByLabel('Название', { exact: true });
    await expect(title).toBeEmpty();
    await press(bar.getByRole('button', { name: 'Предпросмотр', exact: true }));
    const cover = editor
      .getByRole('complementary', { name: 'Живой предпросмотр' })
      .getByRole('img', { name: 'Обложка объявления' });
    await expectServerPhotos(cover, 1);
    await expect(cover).toHaveJSProperty('src', savedCover);
    await expect(cover).toBeInViewport();
    const next = bar.getByRole('button', { name: 'К описанию', exact: true });
    await expect(bar).not.toContainText('Добавьте описание от 15 символов.');
    await expect(next).toBeEnabled();
    await press(next);
    const description = editor.getByRole('textbox', {
      name: 'Описание',
      exact: true,
    });
    await expect(description).toBeFocused();
    await expect(description).toBeInViewport();
    await expect(title).not.toHaveAttribute('required', '');
    await page.screenshot({
      path: info.outputPath('draft-next-description.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await description.fill(
      'Двухкомнатная квартира с видом во двор. Рядом школа и парк.',
    );
    const save = bar.getByRole('button', {
      name: 'Сохранить изменения',
      exact: true,
    });
    const saveDraft = async () => {
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) => endpoint(r, 'PATCH', draftPath),
          saveTimeout,
        ),
        press(save),
      ]);
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({
        id,
        title: '',
        status: 'draft',
      });
    };
    await saveDraft();
    const price = editor.getByRole('textbox', { name: 'Цена, ₽', exact: true });
    await expect(price).toBeFocused(saveTimeout);
    await expect(price).toBeInViewport();
    await expect(bar).not.toContainText('Название');
    await expect(
      bar.getByRole('button', { name: 'К цене', exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByText('Укажите цену больше нуля.', { exact: true }),
    ).toHaveCount(1);
    await page.screenshot({
      path: info.outputPath('draft-missing-price.png'),
      scale: 'css',
      animations: 'disabled',
    });
    await price.fill('11200000');
    const saleType = editor.getByRole('combobox', {
      name: 'Тип продажи',
      exact: true,
    });
    await saveDraft();
    await expect(saleType).toBeFocused(saveTimeout);
    await saleType.selectOption('direct');
    await saveDraft();
    const publish = bar.getByRole('button', {
      name: 'К публикации',
      exact: true,
    });
    await expect(publish).toBeEnabled(saveTimeout);
    await expect(title).toBeEmpty();
    await press(publish);
    const caption = page
      .getByRole('heading', {
        name: /^2-комнатная квартира( в новостройке)?, 48 м²$/,
      })
      .first();
    await expect(caption).toBeVisible(saveTimeout);
    const shown = await caption.innerText();
    await submitReviewedDraft(page, editor, id);
    expect(await (await page.request.get(draftPath)).json()).toMatchObject({
      id,
      status: 'moderation',
      title: shown,
    });
  } finally {
    const draft = await page.request.get(draftPath);
    if (draft.ok()) {
      const { version, status } = await draft.json();
      if (status === 'draft')
        await page.request.delete(draftPath, { data: { version } });
    }
  }
});

test('phone photo controls persist turns and replace the deleted cover', async ({
  page,
}, info) => {
  test.setTimeout(110000);
  await login(page, `agent-${info.project.name}@e2e.test`, 'Кабинет риелтора');
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  const address = `${apartmentSaleAddress}, тест ${randomUUID()}`;
  await fillApartmentDetails(form, { address });
  const created = await createListingDraft(page, form);
  const { id } = (await created.json()) as { id: string };
  const draftPath = `/api/v1/listings/${id}`;
  const mediaPath = '/api/v1/media/listing/' + id;
  const editor = page.locator('#listing-editor');
  const cover = editor.getByRole('img', {
    name: 'Обложка объявления',
    exact: true,
  });
  const bar = editor.locator('[data-editor-bar]');
  const gallery = editor.getByRole('region', { name: 'Файлы объявления' });
  const action = (name: string) =>
    gallery.getByRole('button', { name, exact: true }).first();
  const tap = async (control: Locator, align = false) => {
    await expect(control).toBeEnabled({ timeout: 15000 });
    if (info.project.use.hasTouch) await control.tap();
    else {
      await gallery.locator('li[data-pos="0"]').hover();
      if (align) {
        const stableFrames = await control.evaluate(async (button) => {
          button.scrollIntoView({ block: 'center', behavior: 'instant' });
          let previous: number[] = [];
          let stable = 0;
          for (let i = 0; i < 180; i++) {
            await new Promise<number>((ok) => requestAnimationFrame(ok));
            const r = button.getBoundingClientRect();
            const rect = [r.left, r.top, r.width, r.height, window.scrollY];
            const node = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            const visible =
              button.isConnected &&
              !!node &&
              button.contains(node) &&
              r.left >= 0 &&
              r.top >= 0 &&
              r.right <= innerWidth &&
              r.bottom <= innerHeight &&
              !button.matches(':disabled');
            stable = !visible
              ? 0
              : previous.length &&
                  rect.every((v, j) => Math.abs(v - previous[j]!) < 0.25)
                ? stable + 1
                : 1;
            if (stable >= 3) break;
            previous = rect;
          }
          return stable;
        });
        expect(stableFrames).toBeGreaterThanOrEqual(3);
      }
      await control.click();
    }
  };
  const files = async () => {
    // The UI can spend a full keep-alive interval rotating a photo. Do not
    // reuse a stale Node socket for the independent readback after the click.
    const response = await page.request.get(mediaPath, {
      headers: { Connection: 'close' },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()) as {
      id: string;
      state: string;
      rotation?: number;
    }[];
  };
  const resume = async () => {
    await page.goto(listingsPath);
    await filterOwnerListings(page, address, 'sale');
    await savedDrafts(page)
      .getByRole('button', { name: `Продолжить: ${address}` })
      .click();
    await expect(editor).toBeVisible();
  };
  const snapshot = async (label: string) => {
    const remove = action('Удалить фото');
    await remove.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expect(remove).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(label + '.png'),
      scale: 'css',
    });
  };
  try {
    await resume();
    const input = editor.getByLabel('Добавить фотографию', { exact: true });
    const titleBefore = editor.getByLabel('Название', { exact: true });
    const initialTitle = await titleBefore.inputValue();
    const editedTitle = 'Квартира рядом с парком и рекой';
    await titleBefore.fill(editedTitle);
    await expect(input).toBeEnabled();
    await input.setInputFiles(
      ['living', 'kitchen'].map((name) => ({
        name: name + '.webp',
        mimeType: 'image/webp',
        buffer: readFileSync('components/admin-demo/assets/' + name + '.webp'),
      })),
    );
    await expect(bar).toContainText('Фото 2/21', { timeout: 30000 });
    await expect
      .poll(async () => (await files()).map((p) => p.state), { timeout: 30000 })
      .toEqual(['ready', 'ready']);
    const [first, second] = await files();
    const url = '/api/v1/media/' + first!.id + '/small';
    const thumbUrl = '/api/v1/media/' + first!.id + '/thumb';
    await expect(cover).toHaveAttribute('src', url, { timeout: 15000 });
    const thumb = gallery
      .getByRole('img', { name: 'Фотография объекта' })
      .first();
    // A rotated square keeps its dimensions. Compare the rendered pixels
    // against the expected turn, allowing for WebP recompression.
    const pixels = (image: Locator, degrees: number) =>
      image.evaluate(async (element, angle) => {
        const img = element as HTMLImageElement;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 12;
        const ctx = canvas.getContext('2d')!;
        ctx.translate(6, 6);
        ctx.rotate((angle * Math.PI) / 180);
        ctx.drawImage(img, -6, -6, 12, 12);
        return Array.from(ctx.getImageData(0, 0, 12, 12).data);
      }, degrees);
    // The 240 px and full-size renditions are encoded separately. Rotate
    // each decoded original to obtain its own reference, before any edits.
    const reference = async (image: Locator, source: string) => {
      await expect(image).toHaveJSProperty(
        'src',
        new URL(source, page.url()).href,
      );
      await image.scrollIntoViewIfNeeded();
      const expected = new Map<number, number[]>();
      for (const angle of [0, 90, 270])
        expected.set(angle, await pixels(image, angle));
      return { image, source, expected };
    };
    const references = [
      await reference(cover, url),
      await reference(thumb, thumbUrl),
    ];
    const verifyTurn = async (angle: number) => {
      const orientation = angle ? '?rotation=' + angle : '';
      for (const { image, source, expected } of references) {
        await expect(image).toHaveJSProperty(
          'src',
          new URL(source + orientation, page.url()).href,
        );
        await image.scrollIntoViewIfNeeded();
        const actual = await pixels(image, 0);
        if (image === thumb)
          await expect(image).toHaveJSProperty('naturalWidth', 240);
        const difference = (ref: number[]) =>
          actual.reduce((sum, value, i) => sum + Math.abs(value - ref[i]!), 0) /
          actual.length;
        expect(difference(expected.get(angle)!)).toBeLessThan(9);
        if (angle !== 0)
          expect(difference(expected.get(0)!)).toBeGreaterThan(10);
      }
    };
    await expect(input).toBeEnabled();
    await verifyTurn(0);
    if (info.project.use.hasTouch) {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        input.tap(),
      ]);
      expect(chooser.isMultiple()).toBe(true);
      await chooser.setFiles([]);
      await expect(input).toBeEnabled();
    }
    const title = editor.getByLabel('Название', { exact: true });
    const originalTitle = initialTitle;
    const edit = editedTitle;
    await expect(title).toHaveValue(edit);
    await snapshot('photo-controls');
    for (const [direction, rotation] of [
      ['влево', 270],
      ['вправо', 0],
      ['вправо', 90],
    ] as const) {
      const completed = page.waitForResponse((response) =>
        endpoint(
          response,
          'PUT',
          mediaPath + '/photo/' + first!.id + '/rotation',
        ),
      );
      await tap(action('Повернуть ' + direction));
      expect((await completed).ok()).toBe(true);
      await verifyTurn(rotation);
      await expect(input).toBeEnabled();
      await expect(title).toHaveValue(edit);
      await expect(bar).toContainText('Фото 2/21');
      expect((await files())[0]?.rotation ?? 0).toBe(rotation);
    }
    await title.fill(originalTitle);
    await resume();
    await expect(cover).toHaveAttribute('src', url + '?rotation=90');
    await verifyTurn(90);
    await snapshot('photo-rotated');
    await title.fill(edit);
    const removed = page.waitForResponse((response) =>
      endpoint(response, 'DELETE', '/api/v1/media/' + first!.id),
    );
    await tap(action('Удалить фото'), true);
    expect((await removed).ok()).toBe(true);
    await expect(bar).toContainText('Фото 1/21');
    await expect(title).toHaveValue(edit);
    await expect(cover).toHaveAttribute(
      'src',
      '/api/v1/media/' + second!.id + '/small',
    );
    await expect(thumb).toHaveJSProperty(
      'src',
      new URL('/api/v1/media/' + second!.id + '/thumb', page.url()).href,
    );
    expect((await files()).map((p) => p.id)).toEqual([second!.id]);
    await snapshot('photo-new-cover');
    await title.fill(originalTitle);
    await resume();
    await expect(bar).toContainText('Фото 1/21');
    await expect(cover).toHaveAttribute(
      'src',
      '/api/v1/media/' + second!.id + '/small',
    );
    await expect(thumb).toHaveJSProperty(
      'src',
      new URL('/api/v1/media/' + second!.id + '/thumb', page.url()).href,
    );
    await tap(action('Удалить фото'));
    await expect(bar).toContainText('Фото 0/21');
    await expect(cover).toHaveCount(0);
    await expect(thumb).toHaveCount(0);
    await expect(action('Удалить фото')).toHaveCount(0);
    await expect(input).toBeEnabled();
    expect(await files()).toEqual([]);
    if (info.project.use.hasTouch) {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        input.tap(),
      ]);
      expect(chooser.isMultiple()).toBe(true);
      await chooser.setFiles([]);
    }
    await page.screenshot({
      path: info.outputPath('photo-empty.png'),
      scale: 'css',
    });
  } finally {
    const draft = await page.request.get(draftPath);
    if (draft.ok()) {
      const { version, status } = await draft.json();
      if (status === 'draft')
        await page.request.delete(draftPath, { data: { version } });
    }
  }
});

test('returning to inventory keeps unsynced edits on the same saved draft', async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await login(page, `agent-${info.project.name}@e2e.test`, 'Кабинет риелтора');
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  const address = `${apartmentSaleAddress}, тест ${randomUUID()}`;
  await fillApartmentDetails(form, { address });
  const created = await createListingDraft(page, form);
  const { id } = (await created.json()) as { id: string };
  const draftPath = `/api/v1/listings/${id}`;

  await page.goto(listingsPath);
  await filterOwnerListings(page, address, 'sale');
  const drafts = savedDrafts(page);
  const resume = drafts.getByRole('button', { name: `Продолжить: ${address}` });
  await resume.click();
  const editor = page.locator('#listing-editor');
  const title = editor.getByLabel('Название', { exact: true });
  const price = editor.getByLabel('Цена, ₽', { exact: true });
  const description = editor.getByRole('textbox', {
    name: 'Описание',
    exact: true,
  });
  const save = editor.getByRole('button', {
    name: 'Сохранить изменения',
    exact: true,
  });
  const original = await page.request.get(draftPath);
  expect(original.ok()).toBe(true);
  const originalDraft = await original.json();
  const localTitle = 'Квартира рядом с парком';
  const localDescription = 'Просторная квартира рядом с парком и остановкой.';
  const previewCard = editor.getByRole('complementary', {
    name: 'Живой предпросмотр',
  });
  await previewCard
    .getByRole('button', { name: 'Редактировать название' })
    .click();
  const inlineTitle = previewCard.getByLabel('Название в предпросмотре');
  await inlineTitle.fill(localTitle);
  await inlineTitle.press('Enter');
  await previewCard.getByRole('button', { name: 'Редактировать цену' }).click();
  const inlinePrice = previewCard.getByLabel('Цена в предпросмотре');
  await inlinePrice.fill('9 100 000');
  await inlinePrice.press('Enter');
  await previewCard
    .getByRole('button', { name: 'Редактировать описание' })
    .click();
  const inlineDescription = previewCard.getByLabel('Описание в предпросмотре');
  await inlineDescription.fill(localDescription);
  await inlineDescription.blur();
  await expect(title).toHaveValue(localTitle);
  await expect(price).toHaveValue('9 100 000');
  await expect(description).toHaveValue(localDescription);

  const interrupted = `**${draftPath}`;
  await page.route(interrupted, (route) =>
    route.request().method() === 'PATCH'
      ? route.abort('failed')
      : route.continue(),
  );
  await save.click();
  await expect(
    page.getByText(/Правки полей сохранены в этом браузере/),
  ).toBeVisible();
  await page.unroute(interrupted);

  await editor.getByRole('button', { name: /К списку объявлений/ }).click();
  await expect(
    page.getByText(/Правки черновика остались в этом браузере/),
  ).toBeVisible();
  await expect(drafts.locator('[data-listing-row], tbody tr')).toHaveCount(1);
  const stillOnServer = await page.request.get(draftPath);
  expect(await stillOnServer.json()).toMatchObject({
    id,
    version: originalDraft.version,
    description: originalDraft.description,
  });
  const reopened = page.waitForResponse((response) =>
    endpoint(response, 'GET', draftPath),
  );
  await resume.click();
  expect((await reopened).ok()).toBe(true);
  await expect(title).toHaveValue(localTitle);
  await expect(price).toHaveValue('9 100 000');
  await expect(description).toHaveValue(localDescription);
  const saved = page.waitForResponse((response) =>
    endpoint(response, 'PATCH', draftPath),
  );
  await save.click();
  const result = await saved;
  expect(result.ok()).toBe(true);
  const updated = await result.json();
  expect(updated).toMatchObject({
    id,
    description: localDescription,
    status: 'draft',
  });
  expect(Number(updated.price)).toBe(9100000);
  expect(updated.version).toBe(originalDraft.version + 1);
  const persisted = await page.request.get(draftPath);
  expect(await persisted.json()).toMatchObject({
    id,
    title: localTitle,
    description: localDescription,
    status: 'draft',
    version: updated.version,
  });
});

test('checks the same submission after losing the final response', async ({
  page,
  context,
  browser,
}, info) => {
  test.setTimeout(120000);
  await login(
    page,
    scenarioAgentEmail(info.project.name, 'retry-after'),
    'Кабинет риелтора',
  );
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  const title = '2-комнатная квартира на Тверской улице';
  await fillApartmentDetails(form);
  const recordWrite = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.startsWith(
        '/api/v1/account/listing-drafts/',
      ) &&
      response.request().postDataJSON().form?.attributes?.floor === '11',
    saveTimeout,
  );
  await expect(
    form
      .getByRole('group', { name: 'Быстрый выбор количества комнат' })
      .getByRole('button', { name: '2', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await form.locator('input[name="living_area"]').fill('28');
  await form.getByLabel(/Площадь кухни, м²/).fill('9,5');
  const layout = form
    .locator('summary')
    .filter({ hasText: 'Площади и планировка комнат' });
  await layout.click();
  await form.getByLabel('Площадь комнаты 1, м²', { exact: true }).fill('16');
  await form.getByLabel('Площадь комнаты 2, м²', { exact: true }).fill('12');
  await form.getByLabel('Санузел, м²', { exact: true }).fill('4,5');
  await expect(form.getByLabel('Сумма площадей')).toContainText('42 м²');
  await layout.click();
  await form.locator('input[name="floors"]').fill('17');
  await form.locator('input[name="floor"]').fill('10');
  await form.getByRole('button', { name: 'Этаж выше', exact: true }).click();
  const written = await recordWrite;
  expect(written.status(), await written.text()).toBe(200);
  const draft = await written.json();
  const facts = {
    rooms: '2',
    living_area: '28',
    area: '48',
    kitchen_area: '9.5',
    bathroom_area: '4.5',
    floor: '11',
    floors: '17',
  };
  expect(draft.form).toMatchObject({ step: 2, attributes: facts });
  await expect(form.locator('time[datetime]')).toBeVisible(saveTimeout);
  await expect(form.getByText(/Ожидается синхронизация/)).toHaveCount(0);
  await expect(form.getByText(/Интерактивный макет/)).toHaveCount(0);
  await expect(form.getByLabel(/Площадь кухни, м²/)).toHaveAttribute(
    'inputmode',
    'decimal',
  );
  const second = await browser.newContext();
  try {
    const restored = await second.newPage();
    await login(
      restored,
      scenarioAgentEmail(info.project.name, 'retry-after'),
      'Кабинет риелтора',
    );
    const proof = await restored.request.get(
      '/api/v1/account/listing-drafts/' + draft.id,
    );
    expect(proof.ok()).toBe(true);
    expect(await proof.json()).toMatchObject({
      id: draft.id,
      form: { step: 2, attributes: facts },
    });
    await restored.goto(creationPath + '?draft=' + draft.id);
    const reopened = restored.locator('form.listing-wizard');
    await expect(
      reopened.getByRole('heading', { name: 'Параметры квартиры' }),
    ).toBeVisible(saveTimeout);
    await expect(reopened.locator('input[name="floor"]')).toHaveValue('11');
    await expect(reopened.locator('input[name="floors"]')).toHaveValue('17');
    const restoredKitchen = await revealKitchenArea(reopened);
    await expect(restoredKitchen).toHaveValue('9,5');
    await reopened
      .locator('summary')
      .filter({ hasText: 'Площади и планировка комнат' })
      .click(saveTimeout);
    await expect(
      reopened.getByLabel('Санузел, м²', { exact: true }),
    ).toHaveValue('4,5');
    await expect(reopened.getByLabel('Сумма площадей')).toContainText('42 м²');
  } finally {
    await second.close();
  }
  await captureWizardStage(page, 'step4');
  if (process.env.RAUI_CAPTURE_WIZARD === '1') {
    await layout.click();
    const viewport = page.viewportSize()!;
    try {
      await page.setViewportSize({
        ...viewport,
        height: test.info().project.use.isMobile ? 896 : 1010,
      });
      await layout.evaluate((el) =>
        el.scrollIntoView({ block: 'start', behavior: 'instant' }),
      );
      await expect(form.getByLabel('Сумма площадей')).toBeInViewport({
        ratio: 1,
      });
      await page.screenshot({
        path: test.info().outputPath('step4-layout.png'),
        scale: 'css',
        animations: 'disabled',
      });
    } finally {
      await page.setViewportSize(viewport);
      await layout.click();
    }
  }
  const created = await createListingDraft(page, form);
  const { id } = (await created.json()) as { id: string };
  const { editor } = await prepareApartmentSalePreview(page, id, title, {
    price: '8200000',
  });
  await expect(editor).toBeHidden();

  await expect(
    page.getByText('Комната 1 — 16 м² · Комната 2 — 12 м²', { exact: true }),
  ).toBeVisible();
  const transitions: string[] = [];
  const routePattern = `**/api/v1/listings/${id}/transitions`;
  await page.route(routePattern, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const { status } = request.postDataJSON() as { status: string };
    transitions.push(status);
    if (status !== 'moderation' || transitions.length !== 2)
      return route.continue();
    const committed = await route.fetch();
    expect(committed.ok()).toBe(true);
    expect(await committed.json()).toMatchObject({ id, status: 'moderation' });
    await route.abort('internetdisconnected');
  });

  try {
    const send = page.getByRole('button', { name: 'Отправить на модерацию' });
    await expect(send).toHaveCSS('background-color', 'rgb(0, 106, 145)');
    await expect(send).toHaveCSS('font-size', '14px');
    await page.evaluate(() =>
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: 'instant',
      }),
    );
    await expect(send).toBeVisible();
    await expect(send).toBeEnabled();
    await expect(send).toBeInViewport({ ratio: 1 });
    await send.click({ trial: true });
    if (process.env.RAUI_CAPTURE_WIZARD === '1')
      await page.screenshot({
        path: info.outputPath('step8-action.png'),
        scale: 'css',
        animations: 'disabled',
      });
    await send.click();
    const check = page.getByRole('button', {
      name: 'Проверить статус отправки',
    });
    await expect(check).toBeVisible(saveTimeout);
    const reviewActions = page.getByRole('group', {
      name: 'Действия предпросмотра',
    });
    const sendFeedback = reviewActions.getByRole('alert');
    await expect(sendFeedback).toContainText(
      'Не удалось подтвердить отправку.',
    );
    await expect(sendFeedback).toBeInViewport();
    await expect(check).toHaveAccessibleDescription(
      /Не удалось подтвердить отправку/,
    );
    await expect(
      page.getByRole('heading', { name: 'На модерации', exact: true }),
    ).toHaveCount(0);
    await context.setOffline(true);
    await page
      .getByRole('button', { name: 'Вернуться к редактированию' })
      .click();
    await expect(check).toBeVisible(saveTimeout);
    await check.click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Не удалось проверить статус отправки.' }),
    ).toBeVisible();
    await context.setOffline(false);
    await expect(
      page.getByText(
        'Объявление отправлено на модерацию. Оно появится после одобрения.',
        { exact: true },
      ),
    ).toBeVisible(saveTimeout);
    await expect(
      page.getByRole('heading', { name: 'На модерации', exact: true }),
    ).toBeFocused();
    expect(transitions).toEqual(['processing', 'moderation']);
    const owned = await page.request.get(
      `/api/v1/listings?${new URLSearchParams({ q: title })}`,
    );
    expect(owned.ok()).toBe(true);
    expect(await owned.json()).toMatchObject([{ id, status: 'moderation' }]);
    const history = await page.request.get(`/api/v1/listings/${id}/history`);
    expect(history.ok()).toBe(true);
    expect(
      (
        (await history.json()) as {
          event: string;
          after_data: { status?: string };
        }[]
      ).filter(
        (entry) =>
          entry.event === 'listing.status.changed' &&
          entry.after_data.status === 'moderation',
      ),
    ).toHaveLength(1);
    const inventory = page.locator('#content').getByRole('link', {
      name: 'Мои объявления',
      exact: true,
    });
    await expect(inventory).toHaveCSS('background-color', 'rgb(0, 106, 145)');
    await inventory.click();
    await expect(page).toHaveURL(/\/account\/listings$/);
    const row = page
      .getByRole('article', { name: title, exact: true })
      .or(page.getByRole('row').filter({ hasText: title }));
    await expect(row).toHaveCount(1, saveTimeout);
    await expect(row).toContainText('На модерации');
    const pending = row
      .getByText('На модерации', { exact: true })
      .filter({ visible: true })
      .first();
    await expect(pending).toHaveText('На модерации');
    await expect(pending).toBeVisible();
    await pending.scrollIntoViewIfNeeded();
    if (process.env.RAUI_CAPTURE_WIZARD === '1')
      await page.screenshot({
        path: info.outputPath('step8-moderation.png'),
        scale: 'css',
        animations: 'disabled',
      });
  } finally {
    await context.setOffline(false);
    await page.unroute(routePattern);
  }

  const guest = await browser.newContext();
  try {
    const visitor = await guest.newPage();
    expect(
      (await visitor.request.get(`/api/v1/listings/${id}/public`)).status(),
    ).toBe(404);
    expect((await visitor.request.get(`/listings/${id}`)).status()).toBe(404);
    const search = new URLSearchParams({
      definition: JSON.stringify({
        q: title,
        category: 'secondary',
        dealType: 'sale',
      }),
    });
    await visitor.goto(`/search?${search}`);
    await expect(
      visitor.getByRole('status', { name: 'Количество объявлений' }),
    ).toBeVisible();
    await expect(visitor.locator(`a[href="/listings/${id}"]`)).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

async function dashboardCounts(page: Page) {
  const response = await page.request.get('/api/v1/listings/summary');
  expect(response.ok()).toBe(true);
  const { total, sale, rent, active, drafts, needsAction } =
    (await response.json()) as {
      total: number;
      sale: number;
      rent: number;
      active: number;
      drafts: number;
      needsAction: number;
    };
  const summary = page.getByRole('region', {
    name: 'Мои объявления',
    exact: true,
  });
  for (const [label, count] of [
    ['Активные', active],
    ['Черновики', drafts],
    ['Ждут действий', needsAction],
  ] as const) {
    await expect(
      summary.getByRole('link', {
        name: `${count.toLocaleString('ru-RU')} ${label}`,
        exact: true,
      }),
    ).toBeVisible();
  }
  return [total, sale, rent] as const;
}

test('recovers the first address through the inventory before any draft request arrives and syncs once', async ({
  context,
  page,
}, info) => {
  await login(page, `agent-${info.project.name}@e2e.test`, 'Кабинет риелтора');
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  let blockedDraftWrites = 0;
  const abortDraft = async (route: Route) => {
    if (route.request().method() === 'PUT') {
      blockedDraftWrites++;
      await route.abort();
    } else {
      await route.continue();
    }
  };
  const pattern = '**/api/v1/account/listing-drafts/*';
  await page.route(pattern, abortDraft);
  const listingWrites: string[] = [];
  await page.route(
    /\/api\/v1\/listings(?:\/[^/]+\/transitions)?(?:\?.*)?$/,
    async (route) => {
      const request = route.request();
      if (request.method() !== 'POST') return route.continue();
      listingWrites.push(new URL(request.url()).pathname);
      await route.abort();
    },
  );
  await form.getByRole('button', { name: 'Сдать', exact: true }).click();
  await form
    .getByRole('button', { name: 'Сдать надолго', exact: true })
    .click();
  // Disconnect as soon as the real category data arrives. Waiting for UI
  // stability first can let the 700 ms autosave start a step-zero write.
  const loaded = page
    .waitForResponse((response) =>
      endpoint(response, 'GET', '/api/v1/categories/apartment/attributes'),
    )
    .then(async (response) => {
      expect(response.status()).toBe(200);
      expect(await response.finished()).toBeNull();
      await context.setOffline(true);
    });
  await Promise.all([
    loaded,
    form.getByRole('button', { name: 'Квартира', exact: true }).click(),
  ]);
  const next = form.getByRole('button', { name: 'Указать адрес' });
  await expect(next).toBeEnabled();
  await next.click();
  const address = form.getByRole('textbox', { name: 'Адрес', exact: true });
  const value = `Москва, Тверская улица ${randomUUID()}`;
  await address.fill(value);
  await expect(form.getByText(/Сохранено в этом браузере/)).toBeVisible();
  expect(blockedDraftWrites).toBe(0);
  await context.setOffline(false);
  await page.reload();
  await expect(address).toHaveValue(value);
  const query = new URLSearchParams({ q: value });
  const before = await page.request.get(
    `/api/v1/account/listing-drafts/page?${query}`,
  );
  expect(before.ok()).toBe(true);
  expect((await before.json()).items).toHaveLength(0);
  await expect(form.getByText(/Сохранено в этом браузере/)).toBeVisible();

  await page.goto(listingsPath);
  await filterOwnerListings(page, value, 'rent');
  const drafts = savedDrafts(page);
  const rows = drafts.locator('[data-listing-row], tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.getByText('Сохранено в этом браузере')).toBeVisible();
  const resume = rows.getByRole('link', { name: /^Продолжить:/ });
  const href = await resume.getAttribute('href');
  const localDraftId = new URL(href!, page.url()).searchParams.get('draft');
  expect(localDraftId).toBeTruthy();
  await resume.click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === creationPath &&
      url.searchParams.get('draft') === localDraftId,
  );
  await expect(address).toHaveValue(value);
  await expect(form.getByText(/Сохранено в этом браузере/)).toBeVisible();

  const sync = page.waitForResponse(
    (response) =>
      response.ok() &&
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname.startsWith(
        '/api/v1/account/listing-drafts/',
      ) &&
      response.request().postDataJSON().form.address === value,
  );
  await page.unroute(pattern, abortDraft);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const record = await (await sync).json();
  expect(record).toMatchObject({
    id: localDraftId,
    version: 1,
    form: { address: value, deal: 'long_rent', category: 'apartment', step: 1 },
  });
  await expect(form.locator('time')).toBeVisible();
  await expect(address).toHaveValue(value);
  const after = await page.request.get(
    `/api/v1/account/listing-drafts/page?${query}`,
  );
  expect(after.ok()).toBe(true);
  expect((await after.json()).items).toMatchObject([
    { id: localDraftId, version: 1 },
  ]);
  await page.goto(listingsPath);
  await filterOwnerListings(page, value, 'rent');
  await expect(rows).toHaveCount(1);
  await expect(rows.getByText('Сохранено в этом браузере')).toHaveCount(0);
  await expect(resume).toHaveAttribute('href', href!);
  expect(listingWrites).toEqual([]);
  const csrf = await page.request.get('/api/v1/auth/csrf');
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  expect(
    (
      await page.request.delete(`/api/v1/account/listing-drafts/${record.id}`, {
        data: { version: record.version },
        headers: {
          Origin: new URL(page.url()).origin,
          'X-CSRF-Token': csrfToken,
        },
      })
    ).ok(),
  ).toBe(true);
});

test('independent agent reopens an apartment sale draft, revises its preview and publishes it for guests', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(300000);
  page.setDefaultTimeout(15000);
  await login(page, `agent-${info.project.name}@e2e.test`, 'Кабинет риелтора');
  const [total, sale, rent] = await dashboardCounts(page);
  const withNewDraft = [total + 1, sale + 1, rent];
  await openListingCreation(page);
  const form = page.locator('form.listing-wizard');
  let partialId: string | undefined;
  const savePartialAddress = async (partialAddress: string) => {
    // Autosave and the button issue the same PUT. Observe them separately:
    // only the explicit save should show the manual confirmation.
    const waitForWrite = (prior?: { id: string; version: number }) =>
      page.waitForResponse((response) => {
        const request = response.request();
        const path = new URL(response.url()).pathname;
        const prefix = '/api/v1/account/listing-drafts/';
        if (request.method() !== 'PUT' || !path.startsWith(prefix))
          return false;
        const body = request.postDataJSON();
        return (
          body?.form?.address === partialAddress &&
          body.form.step === 1 &&
          (!prior ||
            (path === prefix + prior.id && body.version === prior.version))
        );
      }, saveTimeout);
    const save = form.getByRole('button', {
      name: 'Сохранить в черновики',
      exact: true,
    });
    const confirmation = form.getByText(
      'Черновик сохранён в кабинете. Можно продолжить сейчас или вернуться позже.',
      { exact: true },
    );
    const [automatic] = await Promise.all([
      waitForWrite(),
      form.getByLabel('Адрес', { exact: true }).fill(partialAddress),
    ]);
    expect(automatic.status()).toBe(200);
    const prior = (await automatic.json()) as {
      id: string;
      version: number;
      updated_at: string;
    };
    expect(prior.id).toBeTruthy();
    expect(prior.version).toBeGreaterThan(0);
    await expect(
      form
        .getByRole('status')
        .filter({ hasText: 'Сохранено в кабинете' })
        .locator('time'),
    ).toHaveAttribute('datetime', prior.updated_at, saveTimeout);
    await expect(save).toBeEnabled(saveTimeout);
    await expect(confirmation).toBeHidden();
    const [stored] = await Promise.all([
      waitForWrite(prior),
      save.click(saveTimeout),
    ]);
    expect(stored.status()).toBe(200);
    await expect(confirmation).toBeVisible(saveTimeout);
    partialId = ((await stored.json()) as { id: string }).id;
    expect(partialId).toBe(prior.id);
    const isPartialEditor = (url: URL) =>
      url.pathname === creationPath &&
      url.searchParams.get('draft') === partialId;
    const otherSession = await browser.newContext();
    try {
      const otherPage = await otherSession.newPage();
      await login(
        otherPage,
        `agent-${info.project.name}@e2e.test`,
        'Кабинет риелтора',
      );
      expect(await dashboardCounts(otherPage)).toEqual(withNewDraft);
      await openAgentInventory(otherPage);
      await filterOwnerListings(otherPage, partialAddress, 'sale', 'published');
      await expect(
        otherPage.getByText('По этим фильтрам объявлений нет.'),
      ).toBeVisible();
      await filterOwnerListings(otherPage, partialAddress, 'sale');
      const results = savedDrafts(otherPage);
      await expect(results.locator('[data-listing-row], tbody tr')).toHaveCount(
        1,
      );
      await results
        .getByRole('link', {
          name: new RegExp(`^Продолжить:.*${partialAddress}$`),
        })
        .click();
      await expect(otherPage).toHaveURL(isPartialEditor, saveTimeout);
      await expect(
        otherPage
          .locator('form.listing-wizard')
          .getByLabel('Адрес', { exact: true }),
      ).toHaveValue(partialAddress);
    } finally {
      await otherSession.close();
    }
    resetE2eRateLimits();
    await page.goto(listingsPath);
    await filterOwnerListings(page, partialId, 'sale');
    const drafts = savedDrafts(page);
    await expect(drafts.locator('[data-listing-row], tbody tr')).toHaveCount(1);
    await drafts
      .getByRole('link', {
        name: new RegExp(`^Продолжить:.*${partialAddress}$`),
      })
      .click();
    await expect(page).toHaveURL(isPartialEditor, saveTimeout);
  };
  await fillApartmentDetails(form, {
    savePartialAddress,
    withAdditionalStations: true,
  });
  const outdoorSection = form.locator('details:not([open])').filter({
    has: page.locator('button[aria-label="Увеличить — Балконы"]'),
  });
  if (await outdoorSection.count())
    await outdoorSection.first().locator(':scope > summary').click();
  const outdoor = form.getByRole('group', { name: 'Балконы и лоджии' });
  const addBalcony = outdoor.getByRole('button', {
    name: 'Увеличить — Балконы',
  });
  await addBalcony.click();
  await addBalcony.click();
  await outdoor.getByRole('button', { name: 'Уменьшить — Лоджии' }).click();
  const title = `Двухкомнатная квартира ${titleLocation()}`;
  expect(partialId).toBeTruthy();
  const saved = await createListingDraft(page, form);
  const initialDraft = saved.request().postDataJSON();
  expect(initialDraft).toMatchObject({
    formDraft: { id: partialId },
    dealType: 'sale',
    property: {
      category: 'secondary',
      attributes: {
        area: 48,
        kitchen_area: 9,
        metro: apartmentSaleMetro,
        metro_walk_minutes: tverskayaRoute.walkMinutes,
        metro_transit_minutes: tverskayaRoute.transitMinutes,
        ...moreApartmentStationAttributes,
        balcony_count: 2,
        loggia_count: 0,
      },
    },
  });
  expect(initialDraft).not.toHaveProperty('title');
  expect(initialDraft).not.toHaveProperty('price');
  const unfinished = await page.request.get('/api/v1/account/listing-drafts');
  expect(unfinished.ok()).toBe(true);
  expect(
    ((await unfinished.json()) as { id: string }[]).map(({ id }) => id),
  ).not.toContain(partialId);
  const dashboard = await page.context().newPage();
  try {
    await dashboard.goto('/account');
    expect(await dashboardCounts(dashboard)).toEqual(withNewDraft);
  } finally {
    await dashboard.close();
  }
  const draft = (await saved.json()) as {
    id: string;
    organization_id: string | null;
  };
  expect(draft.organization_id).toBeNull();
  const visitorContext = await browser.newContext();
  const staffContext = await browser.newContext();
  try {
    const visitor = await visitorContext.newPage();
    const listingPath = `/listings/${draft.id}`;
    expect((await visitor.request.get(listingPath)).status()).toBe(404);
    const { editor, preview } = await prepareApartmentSalePreview(
      page,
      draft.id,
      title,
      {
        saleType: 'alternative',
        withFloorPlan: true,
      },
    );
    await expect(
      preview.getByText('11 000 000 ₽', { exact: true }),
    ).toBeVisible();
    await expect(
      preview.getByText('Москва, Тверская улица, 19', { exact: true }),
    ).toBeVisible();
    const beforeSubmit = await page.request.get(`/api/v1/listings/${draft.id}`);
    expect(beforeSubmit.status()).toBe(200);
    expect((await beforeSubmit.json()).status).toBe('draft');
    expect((await visitor.request.get(listingPath)).status()).toBe(404);
    await page
      .getByRole('button', { name: 'Сохранить в черновики', exact: true })
      .click();
    await expect(
      page.getByText(/Черновик сохранён. Продолжить заполнение/),
    ).toBeVisible();
    await page
      .getByRole('button', {
        name: 'Открыть сохранённый черновик',
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === creationPath &&
        url.searchParams.get('listing') === draft.id,
    );
    await expect(
      editor.getByRole('heading', {
        name: 'Цена и условия',
        exact: true,
        level: 1,
      }),
    ).toBeVisible(saveTimeout);
    await expect(editor.getByLabel('Цена, ₽', { exact: true })).toHaveValue(
      '11 000 000',
    );
    await editor
      .getByRole('button', { name: 'Предпросмотр', exact: true })
      .click();
    await expect(
      preview.getByText('11 000 000 ₽', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Вернуться к редактированию', exact: true })
      .click();
    await expect(preview).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Отправить на модерацию', exact: true }),
    ).toHaveCount(0);
    const revisedDescription =
      'Светлая квартира с отдельной кухней и окнами во двор.';
    const saleType = editor.getByRole('combobox', {
      name: 'Тип продажи',
      exact: true,
    });
    await expect(saleType).toHaveValue('alternative');
    await page
      .getByRole('button', { name: 'Назад к описанию', exact: true })
      .click();
    await expect(
      editor.getByRole('heading', { name: 'Описание', exact: true }),
    ).toBeFocused(saveTimeout);
    await expect(editor.getByLabel('Название', { exact: true })).toHaveValue(
      title,
    );
    await editor
      .getByRole('textbox', { name: 'Описание', exact: true })
      .fill(revisedDescription);
    const [savedDescription] = await Promise.all([
      page.waitForResponse(
        (response) =>
          endpoint(response, 'PATCH', `/api/v1/listings/${draft.id}`),
        saveTimeout,
      ),
      editor
        .getByRole('button', { name: 'К цене и условиям', exact: true })
        .click(),
    ]);
    expect(savedDescription.status(), await savedDescription.text()).toBe(200);
    const persistedDescription = await savedDescription.json();
    expect(Number(persistedDescription.price)).toBe(11000000);
    expect(persistedDescription).toMatchObject({
      id: draft.id,
      description: revisedDescription,
    });
    await expect(saleType).toHaveValue('alternative');
    await saleType.selectOption('direct');
    await editor.getByLabel('Цена, ₽', { exact: true }).fill('10650000');
    await expect(
      editor.getByRole('button', { name: 'Сохранить', exact: true }),
    ).toBeEnabled();
    const savedChanges = page.waitForResponse((response) =>
      endpoint(response, 'PATCH', `/api/v1/listings/${draft.id}`),
    );
    await editor
      .getByRole('button', { name: 'Сохранить', exact: true })
      .click();
    const persistedChanges = await savedChanges;
    expect(persistedChanges.status()).toBe(200);
    expect((await persistedChanges.json()).terms.saleType).toBe('direct');
    await editor
      .getByRole('button', { name: 'Предпросмотр', exact: true })
      .click();
    await expect(
      preview.getByText('10 650 000 ₽', { exact: true }),
    ).toBeVisible();
    await expect(
      preview.getByText(revisedDescription, { exact: true }),
    ).toBeVisible();
    await expect(
      preview.getByRole('img', { name: 'Фото в предпросмотре', exact: true }),
    ).toHaveCount(5);
    await submitReviewedDraft(page, editor, draft.id);
    expect((await visitor.request.get(listingPath)).status()).toBe(404);
    resetE2eRateLimits();
    const staff = await staffContext.newPage();
    await approveListing(staff, draft.id, title);
    expect((await visitor.goto(listingPath))?.status()).toBe(200);
    const publicSnapshot = async () => {
      const response = await visitor.request.get(
        `/api/v1/listings/${draft.id}/public`,
      );
      expect(response.status()).toBe(200);
      const { property, media } = (await response.json()) as {
        property: { attributes: Record<string, unknown> };
        media: { id: string; kind: 'photo' | 'floor_plan' }[];
      };
      return {
        attributes: property.attributes,
        photoIds: media
          .filter(({ kind }) => kind === 'photo')
          .map(({ id }) => id),
        floorPlanIds: media
          .filter(({ kind }) => kind === 'floor_plan')
          .map(({ id }) => id),
      };
    };
    const { attributes, photoIds, floorPlanIds } = await publicSnapshot();
    expect(photoIds).toHaveLength(5);
    expect(floorPlanIds).toHaveLength(1);
    expect(attributes).toMatchObject({
      metro: apartmentSaleMetro,
      metro_walk_minutes: tverskayaRoute.walkMinutes,
      metro_transit_minutes: tverskayaRoute.transitMinutes,
      ...moreApartmentStationAttributes,
      balcony_count: 2,
      loggia_count: 0,
      balcony: true,
      loggia: false,
    });
    await expect(
      visitor.getByRole('heading', { name: title, exact: true }),
    ).toBeVisible();
    const expandedStations = visitor.locator('details').filter({
      has: visitor.getByText('Ещё 1 станция', { exact: true }),
    });
    const locationSummary = visitor.getByRole('group', {
      name: 'Метро и МЦД',
      exact: true,
    });
    for (const name of [
      apartmentSaleMetro,
      ...moreApartmentStations.slice(0, 2).map((station) => station.name),
    ])
      await expect(
        locationSummary.getByText(name, { exact: true }),
      ).toBeVisible();
    const summary = expandedStations.locator('summary');
    const fourthStation = expandedStations.getByText('Пушкинская', {
      exact: true,
    });
    await expect(summary).toBeVisible();
    await expect(fourthStation).toBeHidden();
    await summary.click();
    await expect(fourthStation).toBeVisible();
    await expect(
      expandedStations.getByText('13 мин пешком', { exact: true }),
    ).toBeVisible();
    await expect(summary.getByText('Свернуть', { exact: true })).toBeVisible();
    await summary.click();
    await expect(fourthStation).toBeHidden();
    await expect(
      visitor.getByText('Прямая продажа', { exact: true }),
    ).toBeVisible();
    const gallery = visitor.getByRole('region', {
      name: 'Фотографии',
      exact: true,
    });
    const visiblePhoto = gallery.getByRole('img', {
      name: /^(?:Фото недвижимости|.+, фото) \d+ из 5 — .+/,
    });
    const price = visitor.getByText('10 650 000 ₽', { exact: true }).first();
    const address = visitor
      .getByText('Москва, Тверская улица, 19', { exact: true })
      .first();
    const characteristics = visitor.getByRole('heading', {
      name: 'Характеристики',
      exact: true,
    });
    const plans = visitor.getByRole('region', {
      name: 'Планировки',
      exact: true,
    });
    const description = visitor.getByText(revisedDescription, { exact: true });
    await expect(gallery).toContainText('1 из 5');
    for (const content of [price, address, characteristics, plans, description])
      await expect(content).toBeVisible();
    await expect(
      plans.getByRole('img', { name: 'Планировка объекта' }),
    ).toBeVisible();
    await expect(
      gallery.getByRole('img', { name: 'Планировка объекта' }),
    ).toHaveCount(0);
    await expect(visiblePhoto).toHaveAttribute('src', /\/api\/v1\/media\//);
    const firstPhoto = (await visiblePhoto.getAttribute('src'))!;
    await gallery
      .getByRole('button', { name: 'Следующее фото', exact: true })
      .click();
    await expect(gallery.getByText('2 из 5', { exact: true })).toBeVisible();
    await expect(visiblePhoto).not.toHaveAttribute('src', firstPhoto);
    await expect
      .poll(() =>
        visiblePhoto.evaluate(
          (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await gallery
      .getByRole('button', { name: 'Предыдущее фото', exact: true })
      .click();
    await expect(gallery.getByText('1 из 5', { exact: true })).toBeVisible();
    await expect(visiblePhoto).toHaveAttribute('src', firstPhoto);
    if (
      info.project.use.hasTouch &&
      browser.browserType().name() === 'chromium'
    ) {
      await visiblePhoto.scrollIntoViewIfNeeded();
      const box = await visiblePhoto.boundingBox();
      if (!box)
        throw new Error('The guest photo is not visible for a touch gesture.');
      const touch = await visitorContext.newCDPSession(visitor);
      const y = box.y + box.height / 2;
      try {
        for (const [event, fraction] of [
          ['touchStart', 0.72],
          ['touchMove', 0.5],
          ['touchMove', 0.28],
        ] as const) {
          await touch.send('Input.dispatchTouchEvent', {
            type: event,
            touchPoints: [{ x: box.x + box.width * fraction, y }],
          });
        }
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
      } finally {
        await touch.detach();
      }
      await expect(gallery.getByText('2 из 5', { exact: true })).toBeVisible();
      await expect(visiblePhoto).not.toHaveAttribute('src', firstPhoto);
    }
    const actions = visitor.getByRole('button', {
      name: 'Действия',
      exact: true,
    });
    if (await actions.isVisible()) await actions.click();
    const showLocation = visitor.getByRole('button', {
      name: 'Показать на карте',
      exact: true,
    });
    await expect(showLocation).toHaveAttribute('aria-expanded', 'false');
    await showLocation.click();
    const locationMap = visitor.getByRole('region', {
      name: 'Карта объекта',
      exact: true,
    });
    await expect(
      locationMap.getByText('Широта 55.76, долгота 37.62', { exact: true }),
    ).toBeVisible();
    await expect(
      locationMap.getByRole('img', { name: 'Метка объекта', exact: true }),
    ).toBeVisible();
    const requests = await visitor.requests();
    expect(
      requests.some((request) =>
        new URL(request.url()).pathname.endsWith('/v1/search/map'),
      ),
    ).toBe(false);
    const mapLink = visitor.getByRole('link', {
      name: 'Объявления рядом на карте',
      exact: true,
    });
    const mapUrl = new URL(
      await mapLink.evaluate((link: HTMLAnchorElement) => link.href),
    );
    expect(mapUrl.origin).toBe(new URL(visitor.url()).origin);
    expect(mapUrl.pathname).toBe('/search');
    expect(mapUrl.searchParams.get('mode')).toBe('map');
    const { bounds } = JSON.parse(
      mapUrl.searchParams.get('definition') ?? '{}',
    ) as {
      bounds: [number, number, number, number];
    };
    expect(bounds).toHaveLength(4);
    const [west, south, east, north] = bounds;
    expect(west).toBeLessThan(37.62);
    expect(east).toBeGreaterThan(37.62);
    expect(south).toBeLessThan(55.76);
    expect(north).toBeGreaterThan(55.76);
    await checkProfessionalImage(page, visitor, draft.id);
    await page.goto(listingPath);
    const photoEdit = page.getByRole('link', {
      name: 'Редактировать фото',
      exact: true,
    });
    await expect(photoEdit).toHaveAttribute(
      'href',
      `${listingsPath}?listing=${draft.id}&edit=1&section=photos#listing-editor`,
    );
    await photoEdit.click();
    const activeEditor = page.locator('#listing-editor');
    const photoSection = activeEditor.getByRole('region', {
      name: 'Фото',
      exact: true,
    });
    const photoHeading = photoSection.getByRole('heading', {
      name: 'Фото',
      exact: true,
      level: 3,
    });
    await expect(photoHeading).toBeFocused(saveTimeout);
    await activeEditor
      .getByRole('button', { name: 'Выйти из редактора', exact: true })
      .click();

    const savedCard = activeEditor.getByRole('region', {
      name: 'Сохранённые данные объявления',
    });
    await expect(
      savedCard.getByRole('button', {
        name: 'Указать жилую площадь',
        exact: true,
      }),
    ).toBeVisible();
    await savedCard
      .getByRole('button', { name: 'Улучшить', exact: true })
      .click();
    const livingArea = activeEditor
      .getByRole('region', { name: 'Характеристики', exact: true })
      .getByLabel(/^Жилая площадь/);
    await expect(livingArea).toBeFocused(saveTimeout);
    await livingArea.fill('24');
    const editorFiles = photoSection.getByRole('region', {
      name: 'Файлы объявления',
      exact: true,
    });
    const removedPhotoId = photoIds.at(-1)!;
    const oldPhoto = editorFiles.getByRole('listitem').filter({
      has: page.locator(`img[src*="/${removedPhotoId}/"]`),
    });
    if (info.project.use.hasTouch) {
      await oldPhoto.getByRole('button', { name: /^Редактировать — / }).tap();
    } else await oldPhoto.hover();
    await oldPhoto
      .getByRole('button', { name: 'Удалить фото', exact: true })
      .click();
    await expect(oldPhoto).toHaveCount(0);
    const replacementImage = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 80;
      canvas.height = 40;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#c49bea';
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1]!;
    });
    const [upload] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname.startsWith(
            '/api/v1/media/active-edit/',
          ),
        saveTimeout,
      ),
      editorFiles
        .getByRole('group', { name: 'Загрузка фотографий', exact: true })
        .getByLabel('Добавить фотографию', { exact: true })
        .setInputFiles({
          name: 'replacement-acceptance.png',
          mimeType: 'image/png',
          buffer: Buffer.from(replacementImage, 'base64'),
        }),
    ]);
    expect(upload.status()).toBe(201);
    const { id: replacementId } = (await upload.json()) as { id: string };
    const replacementPath = `/api/v1/media/${replacementId}/small`;
    const nextPhotoIds = [...photoIds.slice(0, -1), replacementId];
    await expect(editorFiles.getByText('5 из 21', { exact: true })).toBeVisible(
      saveTimeout,
    );
    const saveActiveEditor = activeEditor.getByRole('button', {
      name: 'Сохранить изменения',
      exact: true,
    });
    await expect(saveActiveEditor).toBeEnabled(saveTimeout);

    const [savedEdit] = await Promise.all([
      page.waitForResponse(
        (response) =>
          endpoint(
            response,
            'PATCH',
            `/api/v1/listings/${draft.id}/active-edit`,
          ),
        saveTimeout,
      ),
      saveActiveEditor.click(),
    ]);
    expect(savedEdit.request().postDataJSON()).toMatchObject({
      attributes: { living_area: 24 },
      media: { photoIds: nextPhotoIds, floorPlanIds },
    });
    expect(savedEdit.status(), await savedEdit.text()).toBe(200);
    const edit = (await savedEdit.json()) as {
      state: string;
      revision: { moderationCaseId: string; listingVersion: number };
    };
    expect(edit.state).toBe('pending');
    await expect(page.getByText(/Правки отправлены на проверку/)).toBeVisible();
    expect(await publicSnapshot()).toEqual({
      attributes,
      photoIds,
      floorPlanIds,
    });
    expect((await visitor.request.get(replacementPath)).status()).toBe(404);

    resetE2eRateLimits();
    await approveListing(staff, draft.id, title, {
      caseId: edit.revision.moderationCaseId,
      listingVersion: edit.revision.listingVersion,
      description: revisedDescription,
      photoId: replacementId,
    });
    expect(await publicSnapshot()).toEqual({
      attributes: { ...attributes, living_area: 24 },
      photoIds: nextPhotoIds,
      floorPlanIds,
    });
    expect((await visitor.request.get(replacementPath)).status()).toBe(200);
    expect((await visitor.goto(listingPath))?.status()).toBe(200);
    await expect(
      plans.getByRole('img', { name: 'Планировка объекта' }),
    ).toBeVisible();
    await expect(
      visitor.getByRole('link', { name: 'Редактировать фото', exact: true }),
    ).toHaveCount(0);

    const searchPath =
      '/search?' +
      new URLSearchParams({
        definition: JSON.stringify({
          q: title,
          category: 'secondary',
          dealType: 'sale',
        }),
      });
    await expect(async () => {
      await visitor.goto(searchPath);
      await expect(searchResult(visitor, listingPath, title)).toBeVisible({
        timeout: 2000,
      });
    }).toPass({ timeout: 20000 });
  } finally {
    await staffContext.close();
    await visitorContext.close();
  }
});
const apartmentRentals = {
  long_rent: {
    price: '50 000 ₽ / мес.',
    fields: [
      ['Залог, ₽', '25000'],
      ['Комиссия, %', '35'],
    ],
    facts: [
      ['Залог', '25 000 ₽'],
      ['Комиссия', 'Платит арендатор · 35 %'],
      ['Коммунальные платежи', 'Арендатор оплачивает всю квитанцию'],
    ],
  },
  short_rent: {
    price: '4 500 ₽ / сутки',
    fields: [
      ['Залог, ₽', '3000'],
      ['Минимум ночей', '2'],
      ['Максимум гостей', '4'],
      ['Доступно с', '2030-06-28'],
      ['Доступно до (дата выезда)', '2030-07-03'],
    ],
    facts: [
      ['Залог', '3 000 ₽'],
      ['Минимум ночей', '2'],
      ['Максимум гостей', '4'],
      ['Даты заезда и выезда', /28\s+июня.*3\s+июля\s+2030/u],
    ],
  },
} as const;

async function expectRentalFacts(
  container: Locator,
  facts: readonly (readonly [string, string | RegExp])[],
) {
  for (const [label, value] of facts) {
    const row = container.locator('dl > div').filter({
      has: container.page().getByText(label, { exact: true }),
    });
    await expect(row.locator('dd')).toHaveText(value);
  }
}

async function savePublicationForm(
  page: Page,
  form: Locator,
  expected: {
    title: string;
    price: string;
    area: string;
    step?: number;
    attributes?: Record<string, string>;
    terms?: Record<string, string>;
  },
) {
  const save = form.getByRole('button', {
    name: 'Сохранить в черновики',
    exact: true,
  });
  const confirmed = form.getByText(
    'Черновик сохранён в кабинете. Можно продолжить сейчас или вернуться позже.',
    { exact: true },
  );
  const activateSave = async () => {
    await expect(save).toBeEnabled(saveTimeout);
    const [write] = await Promise.all([
      page.waitForResponse((response) => {
        const request = response.request();
        return (
          request.method() === 'PUT' &&
          new URL(response.url()).pathname.startsWith(
            '/api/v1/account/listing-drafts/',
          )
        );
      }, saveTimeout),
      save.press('Enter', saveTimeout),
    ]);
    expect(write.status(), await write.text()).toBe(200);
    await expect(save).toBeEnabled(saveTimeout);
    return write;
  };
  let write = await activateSave();
  // When a background write disables the button before activation, it does
  // not show the manual-save confirmation. Activate once it has settled.
  if (!(await confirmed.isVisible())) {
    await expect(form.getByRole('alert')).toHaveCount(0);
    write = await activateSave();
  }
  await expect(confirmed).toBeVisible(saveTimeout);
  const path = new URL(write.url()).pathname;
  const read = await page.request.get(path);
  expect(read.status(), await read.text()).toBe(200);
  const record = (await read.json()) as { id: string; form: unknown };
  expect(record.form).toMatchObject({
    step: expected.step ?? 3,
    title: expected.title,
    price: expected.price,
    attributes: { area: expected.area, ...expected.attributes },
    ...(expected.terms && { terms: expected.terms }),
  });
  return record.id;
}

async function prepareLongRentalPreview(
  page: Page,
  listingId: string,
  title: string,
  price: string,
  priceLabel: string,
) {
  const draft = page.locator('#listing-editor');
  const sameListing = (url: URL) =>
    url.pathname === creationPath &&
    url.searchParams.get('listing') === listingId;
  const next = (name: string) =>
    draft.getByRole('button', { name, exact: true });
  const stage = (name: string) =>
    draft.getByRole('heading', { name, exact: true, level: 1 });
  await expect(page).toHaveURL(sameListing, saveTimeout);
  await expect(stage('Фото и видео')).toBeVisible(saveTimeout);
  await expect(draft.getByLabel('Описание', { exact: true })).toHaveCount(0);
  await expect(draft.getByLabel(priceLabel, { exact: true })).toHaveCount(0);
  await expect(next('Отправить на модерацию')).toHaveCount(0);
  await uploadDraftPhotos(page, draft, listingId, {
    withFloorPlan: true,
    previewAvailableOnStep: false,
  });

  await next('Далее к описанию').click();
  await expect(stage('Описание')).toBeFocused(saveTimeout);
  const description = 'Тестовое объявление для проверки публикации и поиска.';
  const titleField = draft.getByLabel('Название', { exact: true });
  await titleField.fill(title);
  await expect(titleField).toHaveValue(title);
  await draft.getByLabel('Описание', { exact: true }).fill(description);
  const listingPath = `/api/v1/listings/${listingId}`;
  const [descriptionSaved] = await Promise.all([
    page.waitForResponse(
      (response) => endpoint(response, 'PATCH', listingPath),
      saveTimeout,
    ),
    next('К цене и условиям').click(saveTimeout),
  ]);
  expect(descriptionSaved.status(), await descriptionSaved.text()).toBe(200);
  expect(descriptionSaved.request().postDataJSON()).toMatchObject({
    title,
    description,
  });
  expect(descriptionSaved.request().postDataJSON()).not.toHaveProperty('price');
  expect(await descriptionSaved.json()).toMatchObject({
    id: listingId,
    title,
    description,
    status: 'draft',
  });

  await expect(stage('Цена и условия')).toBeFocused(saveTimeout);
  const priceField = draft.getByLabel(priceLabel, { exact: true });
  await expect(priceField).toBeEmpty();
  const depositField = draft.getByLabel('Залог, ₽', { exact: true });
  const revealRentCard = async (label: string) => {
    const closed = draft.locator(
      '[data-card="' + label + '"]:not([open]) > summary',
    );
    if (await closed.count()) await closed.click();
  };
  await revealRentCard('Залог и предоплата');
  await depositField.fill('25000');
  const [partialPriceSaved] = await Promise.all([
    page.waitForResponse(
      (response) => endpoint(response, 'PATCH', listingPath),
      saveTimeout,
    ),
    next('Сохранить').click(saveTimeout),
  ]);
  expect(partialPriceSaved.status(), await partialPriceSaved.text()).toBe(200);
  expect(partialPriceSaved.request().postDataJSON()).toMatchObject({
    terms: { deposit: 25000 },
  });
  expect(partialPriceSaved.request().postDataJSON()).not.toHaveProperty(
    'price',
  );
  expect(await partialPriceSaved.json()).toMatchObject({ id: listingId });
  await page.reload();
  await expect(page).toHaveURL(sameListing, saveTimeout);
  await expect(stage('Цена и условия')).toBeVisible(saveTimeout);
  await revealRentCard('Залог и предоплата');
  await revealRentCard('Комиссия и бонус');
  await revealRentCard('Комиссия');
  await expect(depositField).toHaveValue('25 000');
  await expect(priceField).toBeEmpty();
  await priceField.pressSequentially(price);
  await priceField.press('Tab');
  await expect(priceField).toHaveValue(
    price.replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
  );
  const payer = draft.getByRole('button', {
    name: 'Платит арендатор',
    exact: true,
  });
  // Keep the first click after Tab on the payer, before choosing utilities.
  await payer.click();
  await expect(payer).toHaveAttribute('aria-pressed', 'true');
  for (const [label, value] of apartmentRentals.long_rent.fields) {
    const field = draft.getByLabel(label, { exact: true });
    await expect(field).toBeVisible();
    await field.fill(value);
  }
  const fullBill = draft.getByRole('button', {
    name: 'Арендатор оплачивает всю квитанцию',
    exact: true,
  });
  await fullBill.click();
  await expect(fullBill).toHaveAttribute('aria-pressed', 'true');
  const [priceSaved] = await Promise.all([
    page.waitForResponse(
      (response) => endpoint(response, 'PATCH', listingPath),
      saveTimeout,
    ),
    next('Сохранить').click(saveTimeout),
  ]);
  expect(priceSaved.status(), await priceSaved.text()).toBe(200);
  expect(priceSaved.request().postDataJSON()).toMatchObject({
    price: Number(price),
    terms: {
      deposit: 25000,
      commission: 35,
      commissionPayer: 'tenant',
      utilitiesIncluded: false,
      utilitiesFullBill: true,
    },
  });
  await expect(page).toHaveURL(sameListing, saveTimeout);
  await page.reload();
  await expect(page).toHaveURL(sameListing, saveTimeout);
  await expect(stage('Цена и условия')).toBeVisible(saveTimeout);
  await expect(priceField).toBeVisible();
  expect(
    Number(
      (await priceField.inputValue()).replaceAll(' ', '').replace(',', '.'),
    ),
  ).toBe(Number(price));
  for (const [label, value] of apartmentRentals.long_rent.fields) {
    await expect(draft.getByLabel(label, { exact: true })).toHaveValue(
      label === 'Залог, ₽' ? '25 000' : value,
    );
  }
  await expect(fullBill).toHaveAttribute('aria-pressed', 'true');
  const restored = await page.request.get(listingPath);
  expect(restored.status(), await restored.text()).toBe(200);
  expect(await restored.json()).toMatchObject({
    id: listingId,
    title,
    description,
    status: 'draft',
  });
  const preview = await openDraftPreview(page, draft);
  await expect(
    preview.getByRole('img', {
      name: 'Планировка в предпросмотре',
      exact: true,
    }),
  ).toBeVisible();
  return preview;
}

const publicationCases = [
  ['land', 'sale', 'Площадь участка, м² *', '750', '3500000', 'Цена, ₽'],
  [
    'land',
    'long_rent',
    'Площадь участка, м² *',
    '750',
    '35000',
    'Цена, ₽ в месяц',
  ],
  ['house', 'sale', 'Площадь дома, м² *', '120', '9500000', 'Цена, ₽'],
  [
    'house',
    'long_rent',
    'Площадь дома, м² *',
    '120',
    '59000',
    'Цена, ₽ в месяц',
  ],
  ['commercial', 'sale', 'Площадь, м² *', '320', '15000000', 'Цена, ₽'],
  [
    'commercial',
    'long_rent',
    'Площадь, м² *',
    '320',
    '59000',
    'Цена, ₽ в месяц',
    'Офис',
  ],
  ['apartment', 'long_rent', 'Площадь, м² *', '48', '50000', 'Цена, ₽ в месяц'],
  [
    'apartment',
    'short_rent',
    'Площадь, м² *',
    '48',
    '4500',
    'Цена, ₽ за сутки',
  ],
  [
    'room',
    'long_rent',
    'Общая площадь, м² *',
    '48',
    '24000',
    'Цена, ₽ в месяц',
  ],
  ['room', 'sale', 'Общая площадь, м² *', '48', '2400000', 'Цена, ₽'],
  ['parking', 'sale', 'Площадь, м² *', '22', '1800000', 'Цена, ₽'],
  ['parking', 'long_rent', 'Площадь, м² *', '15', '8000', 'Цена, ₽ в месяц'],
  [
    'house',
    'short_rent',
    'Площадь дома, м² *',
    '120',
    '4500',
    'Цена, ₽ за сутки',
  ],
  ['townhouse', 'sale', 'Площадь дома, м² *', '120', '9500000', 'Цена, ₽'],
  [
    'townhouse',
    'long_rent',
    'Площадь дома, м² *',
    '120',
    '59000',
    'Цена, ₽ в месяц',
  ],
  [
    'aparthotel',
    'long_rent',
    'Площадь, м² *',
    '48',
    '50000',
    'Цена, ₽ в месяц',
  ],
  [
    'commercial',
    'long_rent',
    'Площадь участка, м² *',
    '750',
    '35000',
    'Цена, ₽ в месяц',
    'Коммерческая земля',
  ],
] as const;

const roomPublicationFields = [
  ['rooms_in_apartment', 'Комнат в квартире', 3],
  ['rooms_for_rent', 'Комнат в аренду', 1],
  ['room_area', 'Площадь комнаты, м²', 16.5],
] as const;

const parkingPublicationFields = {
  sale: [
    ['parking_unit_type', 'Тип объекта', 'garage', 'Гараж'],
    ['parking_status', 'Статус', 'owned', 'Собственность'],
    ['electricity', 'Электричество', true, 'Да'],
    ['fire_suppression', 'Пожаротушение', false, 'Нет'],
  ],
  long_rent: [
    ['parking_unit_type', 'Тип объекта', 'parking_space', 'Машино-место'],
    ['parking_facility_type', 'Вид паркинга', 'underground', 'Подземный'],
    ['heating', 'Отопление', false, 'Нет'],
    ['fire_suppression', 'Пожаротушение', true, 'Да'],
  ],
} as const;

for (const [
  category,
  dealType,
  areaLabel,
  size,
  price,
  priceLabel,
  commercialType,
] of publicationCases) {
  const isCommercialLand = commercialType === 'Коммерческая земля';
  const scenarioType = isCommercialLand ? 'commercial-land' : category;
  test(`publishes ${scenarioType} for ${dealType} and a guest finds it`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(210000);
    const apartmentLongRental =
      category === 'apartment' && dealType === 'long_rent';
    const roomLongRental = category === 'room' && dealType === 'long_rent';
    const landLongRental = category === 'land' && dealType === 'long_rent';
    const roomFields =
      category === 'room'
        ? roomPublicationFields.filter(
            ([key]) => roomLongRental || key !== 'rooms_for_rent',
          )
        : [];
    const parkingFields =
      category === 'parking' ? parkingPublicationFields[dealType] : [];
    const verifyProperty = roomFields.length > 0 || parkingFields.length > 0;
    const propertyAttributes = Object.fromEntries(
      [...roomFields, ...parkingFields].map(([key, , value]) => [key, value]),
    );
    const draftAttributes = Object.fromEntries(
      Object.entries(propertyAttributes).map(([key, value]) => [
        key,
        String(value),
      ]),
    );
    const rentDuration = roomLongRental ? 'several_months' : undefined;
    const houseOffer =
      category === 'house' && dealType === 'long_rent' ? 'part' : undefined;
    const commercialLeaseType =
      commercialType === 'Офис' ? 'sublease' : undefined;
    const termsToVerify =
      rentDuration || houseOffer || commercialLeaseType
        ? {
            ...(rentDuration && { longRentDuration: rentDuration }),
            ...(houseOffer && { houseOffer }),
            ...(commercialLeaseType && { commercialLeaseType }),
          }
        : undefined;
    if (apartmentLongRental) await mockStationRoutes(page);
    await login(
      page,
      scenarioAgentEmail(info.project.name, `${scenarioType}-${dealType}`),
      'Кабинет риелтора',
    );
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Разместить объявление', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('link', { name: 'Создать объявление', exact: true })
      .click();
    await expect(page).toHaveURL(/\/account\/listings\/new(?:\?|$)/);
    const form = page.locator('form.listing-wizard');
    const categoryName = {
      land: 'Участок',
      house: 'Дом/коттедж',
      commercial: 'Коммерческая недвижимость',
      apartment: 'Квартира',
      room: 'Комната',
      parking: 'Гараж/парковка',
      townhouse: 'Таунхаус',
      aparthotel: 'Апартаменты',
    };
    const dealName = {
      sale: 'Продать',
      long_rent: 'Сдать надолго',
      short_rent: 'Сдать посуточно',
    };
    if (dealType !== 'sale')
      await form.getByRole('button', { name: 'Сдать', exact: true }).click();
    await form
      .getByRole('button', { name: dealName[dealType], exact: true })
      .click();
    await form
      .getByRole('button', { name: categoryName[category], exact: true })
      .click();
    if (category === 'commercial') {
      await form
        .getByLabel(/Тип коммерческого помещения/)
        .selectOption({ label: commercialType ?? 'Склад' });
    }
    await expect(form.locator('time')).toBeVisible();
    const next = form.getByRole('button', {
      name: /^(Указать адрес|К характеристикам|К цене и условиям|К фото и видео|Перейти к фотографиям)$/,
    });
    await next.click();
    await openManualAddress(form);
    await form
      .getByRole('combobox', { name: 'Регион', exact: true })
      .selectOption('moscow');
    for (const [label, value] of [
      ['Адрес', 'Москва, Тверская улица, 19'],
      ['Населённый пункт', 'Москва'],
      ['Долгота', String(listingPoint.lon)],
      ['Широта', String(listingPoint.lat)],
    ] as const) {
      await form.getByLabel(label, { exact: true }).fill(value);
    }
    if (apartmentLongRental) {
      await selectTverskaya(form);
    } else if (dealType === 'sale') {
      await expect(
        form.getByRole('group', { name: 'Ближайшие станции', exact: true }),
      ).toBeHidden();
    }
    await expect(form.locator('time')).toBeVisible();
    await next.click();
    const area = form.getByLabel(areaLabel, { exact: true });
    await expect(area).toBeVisible();
    await next.click();
    await expect(area).toBeVisible();
    await area.pressSequentially(size);
    await area.press('Tab');
    await expect(area).toHaveValue(size);
    if (category === 'apartment' || category === 'aparthotel') {
      // Verify the initial state before opening the optional area fields.
      if (category === 'aparthotel')
        await expect(form.locator('details[data-section][open]')).toHaveCount(
          0,
        );
      const kitchen = await revealKitchenArea(form);
      await kitchen.fill('9');
      if (category === 'aparthotel') {
        await kitchen
          .locator('xpath=ancestor::details[@open][1]')
          .locator(':scope > summary')
          .click(saveTimeout);
        await expect(kitchen).toBeHidden(saveTimeout);
        await expect(kitchen).toHaveValue('9');
      }
    }

    const input = (key: string) =>
      form.locator('input[name="' + key + '"]:not([type=hidden])').first();
    if (['apartment', 'room', 'aparthotel'].includes(category)) {
      await input('floor').fill('5');
      await input('floors').fill('12');
    }
    if (apartmentLongRental)
      await form
        .getByRole('group', { name: 'Быстрый выбор количества комнат' })
        .getByRole('button', { name: '2', exact: true })
        .click();
    else if (
      ['house', 'townhouse', 'apartment', 'aparthotel'].includes(category)
    )
      await form
        .getByRole('group', { name: 'Быстрый выбор количества комнат' })
        .getByRole('button', { name: '2', exact: true })
        .click();
    if (category === 'house' || category === 'townhouse') {
      await input('land_area').fill('750');
      await input('floors').fill('2');
    }
    if ((category === 'land' && dealType === 'long_rent') || isCommercialLand) {
      await form
        .locator('select[name=land_category]')
        .selectOption('settlement');
      await form.locator('input[name=land_status][value="ИЖС"] + span').click();
    }
    if (category === 'commercial' && !isCommercialLand)
      await form
        .locator('select[name=commercial_building_use]')
        .selectOption(
          commercialType === 'Офис' ? 'business_center' : 'warehouse',
        );

    if (isCommercialLand) {
      await expect(form.getByLabel('Комнаты', { exact: true })).toHaveCount(0);
      await expect(form.getByLabel('Этаж', { exact: true })).toHaveCount(0);
    }
    if (apartmentLongRental) {
      await expect(
        form.getByRole('group', { name: 'Ближайшие станции', exact: true }),
      ).toBeHidden();
      const bathroom = form.getByRole('group', {
        name: 'Санузел',
        exact: true,
      });
      const layout = form
        .locator('details:not([open])')
        .filter({ has: page.locator('legend', { hasText: 'Санузел' }) });
      if (await layout.count())
        await layout.locator(':scope > summary').click();
      const combined = bathroom.getByRole('button', {
        name: 'Увеличить — Совмещённые санузлы',
        exact: true,
      });
      await combined.click();
      await combined.click();
      await bathroom
        .getByRole('button', {
          name: 'Увеличить — Раздельные санузлы',
          exact: true,
        })
        .click();
    }
    const panels = form.locator('details[data-section]');
    if (
      ['room', 'commercial', 'parking', 'aparthotel'].includes(category) &&
      !isCommercialLand
    ) {
      expect(await panels.count()).toBeGreaterThan(0);
      await expect(form.locator('details[data-section][open]')).toHaveCount(0);
      if (category === 'parking')
        for (const summary of await form
          .locator('details[data-section] > summary')
          .all())
          await summary.click();
    }
    if (verifyProperty) {
      await expect(form.getByLabel('Комнаты', { exact: true })).toHaveCount(0);
      for (const [code, , value] of roomFields)
        await input(code).fill(String(value));
      if (roomLongRental) {
        const offered = form.getByLabel('Комнат в аренду', { exact: true });
        await offered.fill('4');
        await next.click();
        await expect(form.getByRole('alert')).toHaveText(
          'Сдаваемых комнат не может быть больше, чем комнат в квартире.',
        );
        await expect(offered).toBeFocused();
        await expect(form.locator('[data-room-fields]:visible')).toHaveCount(1);
        await offered.fill('1');
      }
      if (category === 'room' && dealType === 'sale')
        await expect(
          form.getByLabel('Комнат в аренду', { exact: true }),
        ).toBeHidden();
      for (const [, label, , choice] of parkingFields) {
        const group = form.getByRole('group', {
          name: new RegExp('^' + label),
        });
        const option = group.getByText(choice, { exact: true });
        if (info.project.use.hasTouch) await option.tap();
        else await option.click();
        await expect(
          group.getByRole('radio', { name: choice, exact: true }),
        ).toBeChecked();
      }
    }
    const selectedFacts: Record<string, string | number | boolean> = {};
    if (dealType === 'sale' && category !== 'room') {
      const field = (name: string) =>
        form.locator('[name="' + name + '"]').first();
      const pick = async (name: string, value: string) => {
        const option = form.locator(
          'input[name="' + name + '"][value="' + value + '"]',
        );
        const empty = form.locator(
          'input[name="' + name + '"][value=""] + span',
        );
        const inactive = !(await empty.count())
          ? null
          : await empty.evaluate(
              (node) => getComputedStyle(node).backgroundColor,
            );
        await option.locator('+ span').click();
        await expect(option).toBeChecked();
        if (inactive) {
          await expect(empty).toHaveCSS('background-color', inactive);
          await expect(option.locator('+ span')).not.toHaveCSS(
            'background-color',
            inactive,
          );
        }
        selectedFacts[name] = value === 'true' ? true : value;
      };
      const country = ['land', 'house', 'townhouse'].includes(category);
      const sections = form.locator('details[data-section]');
      const section = (name: string) =>
        form.locator('details[data-section="' + name + '"]');
      const setExpanded = async (expanded: string[]) => {
        for (const row of await sections.all()) {
          const id = await row.getAttribute('data-section');
          if (
            (await row.evaluate((node) => node.hasAttribute('open'))) !==
            expanded.includes(id!)
          )
            await row.locator(':scope > summary').click();
        }
      };
      if (country) {
        await expect(form.locator('details[data-section][open]')).toHaveCount(
          0,
        );
        for (const id of ['utilities', 'access', 'site', 'security'])
          await expect(section(id)).toBeVisible();
        await setExpanded([
          'building',
          'utilities',
          'access',
          'site',
          'security',
          'other',
        ]);
        for (const name of [
          'bathhouse',
          'swimming_pool',
          'barbecue',
          'terrace',
          'gazebo',
          'fence',
          'security',
        ]) {
          await expect(field(name)).toHaveAttribute('type', 'checkbox');
          await expect(field(name)).not.toBeChecked();
        }
        const tag = async (name: string) => {
          await field(name).locator('+ span').click();
          await expect(field(name)).toBeChecked();
          selectedFacts[name] = true;
        };
        await tag('fence');
        await tag('gazebo');
        await tag('barbecue');
        if (category !== 'land') await tag('garage_on_site');
        await field('highway_distance').fill('3,5');
        selectedFacts.highway_distance = 3.5;
        await expect(field('highway_distance')).toHaveAttribute('type', 'text');
      }
      if (category === 'land') {
        for (const name of [
          'water_supply',
          'sewerage',
          'land_category',
          'land_status',
          'land_access',
          'land_shape',
        ]) {
          await expect(field(name), name).toBeVisible();
          await expect(field(name), name).toBeEnabled();
        }
        await field('land_category').selectOption('industrial');
        await form
          .getByRole('button', { name: 'Полное название категории земли' })
          .click();
        await expect(form.getByRole('tooltip')).toContainText(
          'земли для обеспечения космической деятельности',
        );
        await page.keyboard.press('Escape');
        await field('land_category').selectOption('settlement');
        selectedFacts.land_category = 'settlement';
        await pick('land_status', 'ИЖС');
        await pick('land_access', 'asphalt');
        await pick('land_shape', 'rectangular');
        await pick('water_supply', 'true');
        await pick('country_gas_source', 'none');
        await expect(field('gas_supply')).toHaveCount(0);
      } else if (category === 'house' || category === 'townhouse') {
        for (const name of [
          'land_area',
          'country_house_material',
          'floors',
          'country_heating_type',
          'water_supply',
          'sewerage',
          'country_gas_source',
          'country_indoor_bathroom',
          'electricity',
          'garage_on_site',
          'parking',
        ]) {
          await expect(field(name), name).toBeVisible();
          await expect(field(name), name).toBeEnabled();
        }
        await field('land_area').fill('750');
        await field('floors').fill('2');
        Object.assign(selectedFacts, { land_area: 750, floors: 2 });
        await pick('country_house_material', 'brick');
        await pick('country_gas_source', 'connected');
        await form
          .locator('select[name=country_heating_type]')
          .selectOption('central_gas');
        selectedFacts.country_heating_type = 'central_gas';
        await pick('country_indoor_bathroom', 'true');
        for (const code of ['gas_supply', 'heating', 'bathroom'])
          await expect(field(code)).toHaveCount(0);
      } else if (category === 'parking') {
        await pick('security', 'true');
        await pick('heating', 'true');
        await pick('ventilation', 'true');
      } else if (category === 'commercial') {
        await expect(
          form.locator('select[name=commercial_building_use]'),
        ).toBeVisible();
        await expect(form.getByText('Тип дома', { exact: true })).toHaveCount(
          0,
        );
        await setExpanded(['building']);
        const year = field('building_year'),
          height = field('ceiling_height');
        await year.fill('2021');
        await height.fill('3,1');
        await height.press('ArrowUp');
        await expect(height).toHaveValue('3.2');
        Object.assign(selectedFacts, {
          building_year: 2021,
          ceiling_height: 3.2,
        });
      }
      if (country) {
        await setExpanded([]);
        await expect(section('security').locator('summary small')).toHaveText(
          '1 / 2',
        );
        await expect(section('site').locator('summary small')).toHaveText(
          category === 'land' ? '2 / 5' : '3 / 6',
        );
        await expect(field('gazebo')).toBeChecked();
        if (process.env.RAUI_CAPTURE_WIZARD === '1') {
          const original = page.viewportSize()!;
          const nav = form.locator('[data-property-navigation]');
          const shot = async (label: string) => {
            await expect(form.getByText(/Ожидается синхронизация/)).toHaveCount(
              0,
              saveTimeout,
            );
            await expect(nav).toBeInViewport({ ratio: 0.95 });
            await expect(nav).toHaveCSS('position', 'sticky');
            await expect(
              nav.getByText(/Перейти к фотографиям|К фото и видео/),
            ).toBeInViewport({ ratio: 1 });
            await page.screenshot({
              path: test
                .info()
                .outputPath('category-' + category + '-' + label + '-390.png'),
              animations: 'disabled',
              scale: 'css',
            });
          };
          try {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.evaluate(() =>
              window.scrollTo({ top: 0, behavior: 'instant' }),
            );
            await shot('closed');
            await setExpanded(['site', 'security']);
            await section('utilities').evaluate((el) =>
              el.scrollIntoView({ block: 'start', behavior: 'instant' }),
            );
            await shot('opened');
            await setExpanded(['utilities', 'access']);
            await section('utilities').evaluate((el) =>
              el.scrollIntoView({ block: 'start', behavior: 'instant' }),
            );
            await shot('utilities');
            await setExpanded([
              'building',
              'utilities',
              'access',
              'site',
              'security',
              'other',
            ]);
            await page.setViewportSize({ width: 740, height: 360 });
            await page.evaluate(() =>
              window.scrollTo({
                top: document.documentElement.scrollHeight / 2,
                behavior: 'instant',
              }),
            );
            await expect(nav).toBeInViewport({ ratio: 0.95 });
            await page.evaluate(() =>
              window.scrollTo({
                top: document.documentElement.scrollHeight,
                behavior: 'instant',
              }),
            );
            const draft = form.getByRole('group', {
              name: 'Действия с черновиком',
            });
            if (await draft.isVisible()) {
              const box = await draft.boundingBox();
              expect(box!.y + box!.height).toBeLessThanOrEqual(
                (await nav.boundingBox())!.y + 1,
              );
            }
          } finally {
            await page.setViewportSize(original);
          }
        }
      }
    }
    await expect(form.locator('time')).toBeVisible(saveTimeout);
    if (category === 'room') {
      await expect(
        form.locator(
          '[name="rooms"]:visible, [name="land_area"]:visible, [name="parking_unit_type"]:visible',
        ),
      ).toHaveCount(0);
      await expect(form.locator('[name="room_area"]')).toBeVisible();
    }
    if (
      ['land', 'house', 'commercial', 'parking', 'townhouse'].includes(category)
    ) {
      for (const code of [
        'apartment_type',
        'loggia_count',
        'balcony_count',
        'lift',
        'room_area',
      ])
        await expect(form.locator('[name="' + code + '"]:visible')).toHaveCount(
          0,
        );
      if (category !== 'house' && category !== 'townhouse')
        for (const code of [
          'kitchen_area',
          'living_area',
          'rooms',
          'room_details',
          'bathroom_area',
        ])
          await expect(
            form.locator('[name="' + code + '"]:visible'),
          ).toHaveCount(0);
    }
    const setPanels = async (open: boolean) => {
      for (const row of await panels.all()) {
        if ((await row.evaluate((el) => el.hasAttribute('open'))) !== open)
          await row.locator(':scope > summary').click();
      }
    };
    await setPanels(false);
    if (process.env.RAUI_CAPTURE_WIZARD === '1') {
      const viewport = page.viewportSize()!;
      try {
        await expect(form.getByText(/Ожидается синхронизация/)).toHaveCount(
          0,
          saveTimeout,
        );
        for (const width of [viewport.width, 390, 320]) {
          await setPanels(false);
          await page.setViewportSize({
            width,
            height: width > 500 ? 1000 : 844,
          });
          await page.evaluate(() =>
            window.scrollTo({ top: 0, behavior: 'instant' }),
          );
          await expect
            .poll(() =>
              page.evaluate(
                () =>
                  document.documentElement.scrollWidth -
                  document.documentElement.clientWidth,
              ),
            )
            .toBeLessThanOrEqual(1);
          await page.screenshot({
            path: test
              .info()
              .outputPath(
                'category-' +
                  scenarioType +
                  '-' +
                  dealType +
                  '-' +
                  width +
                  '.png',
              ),
            scale: 'css',
            animations: 'disabled',
          });
          const nav = form.locator('[data-property-navigation]');
          await expect(nav.getByText('Назад', { exact: true })).toBeInViewport({
            ratio: 1,
          });
          await expect(next).toBeInViewport({ ratio: 1 });
          if (width === 390 || width === 320) {
            await setPanels(true);
            expect(
              await page.evaluate(
                () =>
                  document.documentElement.scrollWidth -
                  document.documentElement.clientWidth,
              ),
            ).toBeLessThanOrEqual(1);
          }
          if (width === 390) {
            await page.evaluate(() =>
              window.scrollTo({ top: 0, behavior: 'instant' }),
            );
            const height = await page.evaluate(
              () => document.documentElement.scrollHeight,
            );
            await page.setViewportSize({ width, height });
            await page.screenshot({
              path: test
                .info()
                .outputPath(
                  `category-${scenarioType}-${dealType}-full-390.png`,
                ),
              scale: 'css',
              animations: 'disabled',
              fullPage: true,
            });
          }
        }
      } finally {
        await page.setViewportSize(viewport);
      }
    }
    await setPanels(false);
    const titleSuffix = titleLocation();
    const titlePrefix =
      (isCommercialLand
        ? 'Участок под коммерцию'
        : category === 'parking'
          ? 'Гараж'
          : category === 'house'
            ? 'Дом'
            : categoryName[category]) + ' ';
    const title = titlePrefix + titleSuffix;
    let saved: Response;
    if (apartmentLongRental) {
      const persistedDraftId = await savePublicationForm(page, form, {
        step: 2,
        title: '',
        price: '',
        area: size,
      });
      await expect(form.getByLabel('Заголовок', { exact: true })).toBeHidden();
      await expect(form.getByLabel(priceLabel, { exact: true })).toBeHidden();
      saved = await createListingDraft(page, form);
      const initialDraft = saved.request().postDataJSON();
      expect(initialDraft).toMatchObject({
        formDraft: { id: persistedDraftId },
        dealType,
        property: {
          category,
          attributes: {
            area: Number(size),
            metro: apartmentSaleMetro,
            metro_walk_minutes: tverskayaRoute.walkMinutes,
            metro_transit_minutes: tverskayaRoute.transitMinutes,
            combined_bathrooms: 2,
            separate_bathrooms: 1,
          },
        },
      });
      expect(initialDraft).not.toHaveProperty('title');
      expect(initialDraft).not.toHaveProperty('price');
    } else {
      const expected = {
        step: 2,
        title: '',
        price: '',
        area: size,
        attributes: draftAttributes,
      };
      const persistedDraftId = await savePublicationForm(page, form, expected);
      if (
        verifyProperty ||
        termsToVerify ||
        landLongRental ||
        dealType === 'short_rent'
      ) {
        await page.goto(creationPath + '?draft=' + persistedDraftId);
        await expect(area).toHaveValue(size, saveTimeout);
        await setPanels(true);
        for (const [code, , value] of roomFields)
          await expect(input(code)).toHaveValue(
            code === 'room_area'
              ? String(value).replace('.', ',')
              : String(value),
          );
        for (const [code, , value] of parkingFields)
          await expect(
            form.locator('input[name="' + code + '"][value="' + value + '"]'),
          ).toBeChecked();
        await setPanels(false);
      }
      saved = await createListingDraft(page, form);
      const payload = saved.request().postDataJSON();
      expect(payload).toMatchObject({
        formDraft: { id: persistedDraftId },
        dealType,
        property: {
          category,
          attributes: {
            area: Number(size),
            ...propertyAttributes,
            ...(commercialType && { commercial_property_type: commercialType }),
          },
        },
      });
      expect(payload).not.toHaveProperty('price');
      expect(payload).not.toHaveProperty('title');
    }
    const { id } = (await saved.json()) as { id: string };
    const rental =
      category === 'apartment' ? apartmentRentals[dealType] : undefined;
    const staff = await browser.newContext();
    const guest = await browser.newContext();
    try {
      const visitor = await guest.newPage();
      const path = '/listings/' + id;
      const draft = page.locator('article.panel').filter({
        has: page.getByRole('heading', { name: title, exact: true }),
      });
      const editor = page.locator('#listing-editor');
      let preview: Locator;
      if (apartmentLongRental)
        preview = await prepareLongRentalPreview(
          page,
          id,
          title,
          price,
          priceLabel,
        );
      else {
        await expect(
          editor.getByRole('heading', {
            name: 'Фото и видео',
            exact: true,
            level: 1,
          }),
        ).toBeVisible(saveTimeout);
        await uploadDraftPhotos(page, editor, id, {
          withFloorPlan: category === 'room',
          previewAvailableOnStep: false,
        });
        const action = (name: string) =>
          editor.getByRole('button', { name, exact: true });
        await action('Далее к описанию').click();
        await editor.getByLabel('Название', { exact: true }).fill(title);
        await editor
          .getByLabel('Описание', { exact: true })
          .fill(
            'Просторный объект в удобном районе с отличной транспортной доступностью.',
          );
        await action('К цене и условиям').click();
        const priceInput = editor.getByLabel(priceLabel, { exact: true });
        await expect(priceInput).toBeEmpty(saveTimeout);
        if (
          dealType === 'sale' &&
          ['room', 'house', 'townhouse'].includes(category)
        )
          await editor.locator('select[name=saleType]').selectOption('direct');
        if (dealType === 'short_rent') {
          for (const [label, value] of apartmentRentals.short_rent.fields)
            await editor.getByLabel(label, { exact: true }).fill(value);
        }
        if (
          dealType === 'long_rent' &&
          !['commercial', 'parking', 'land'].includes(category)
        )
          await editor
            .getByRole('button', { name: 'Включены в стоимость', exact: true })
            .click();
        if (rentDuration)
          await editor
            .locator('select[name=longRentDuration]')
            .selectOption(rentDuration);
        if (houseOffer)
          await editor
            .locator('select[name=houseOffer]')
            .selectOption(houseOffer);
        if (category === 'commercial' && dealType === 'long_rent')
          await editor
            .locator('select[name=commercialLeaseType]')
            .selectOption(commercialLeaseType ?? 'direct');
        await priceInput.fill(price);
        await priceInput.press('Tab');
        await expect(priceInput).toHaveValue(
          price.replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
        );
        const savePrice = action('Сохранить');
        await expect(savePrice).toBeVisible(saveTimeout);
        await expect(savePrice).toBeEnabled(saveTimeout);
        const [write] = await Promise.all([
          page.waitForResponse(
            (r) => endpoint(r, 'PATCH', '/api/v1/listings/' + id),
            saveTimeout,
          ),
          savePrice.click(saveTimeout),
        ]);
        expect(write.status(), await write.text()).toBe(200);
        expect(await write.json()).toMatchObject({
          id,
          title,
          ...(termsToVerify && { terms: termsToVerify }),
        });
        await page.reload();
        // The API can return the saved price with two fractional digits.
        const rubles = price.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
        await expect(priceInput).toHaveValue(
          new RegExp('^' + rubles + '(?:,00)?$'),
          saveTimeout,
        );
        if (rentDuration)
          await expect(
            editor.locator('select[name=longRentDuration]'),
          ).toHaveValue(rentDuration);
        if (houseOffer)
          await expect(editor.locator('select[name=houseOffer]')).toHaveValue(
            houseOffer,
          );
        if (commercialLeaseType)
          await expect(
            editor.locator('select[name=commercialLeaseType]'),
          ).toHaveValue(commercialLeaseType);
        preview = await openDraftPreview(page, editor);
      }
      if (rental) {
        await expect(
          preview.getByText(rental.price, { exact: true }),
        ).toBeVisible();
        await expectRentalFacts(preview, rental.facts);
      }
      await submitReviewedDraft(page, draft, id);
      expect((await visitor.request.get(path)).status()).toBe(404);
      await approveListing(await staff.newPage(), id, title);
      expect((await visitor.goto(path))?.status()).toBe(200);
      const heading = visitor.getByRole('heading', {
        name: title,
        exact: true,
      });
      await expect(heading).toBeVisible();
      if (process.env.RAUI_CAPTURE_WIZARD === '1') {
        await visitor.screenshot({
          path: test
            .info()
            .outputPath('published-' + scenarioType + '-' + dealType + '.png'),
          scale: 'css',
          animations: 'disabled',
        });
      }
      if (
        Object.keys(selectedFacts).length > 0 ||
        verifyProperty ||
        landLongRental ||
        houseOffer ||
        commercialLeaseType
      ) {
        const publicListing = await visitor.request.get(
          `/api/v1/listings/${id}/public`,
        );
        expect(publicListing.ok()).toBe(true);
        const listing = await publicListing.json();
        expect(listing.property.attributes).toMatchObject({
          area: Number(size),
          ...propertyAttributes,
          ...selectedFacts,
        });
        if (category === 'parking')
          expect(listing.property.attributes).not.toHaveProperty(
            'water_supply',
          );
        if (rentDuration)
          expect(listing.rentalTerms.longRentDuration).toBe(rentDuration);
        if (category === 'room' && dealType === 'sale') {
          expect(listing.property.attributes).not.toHaveProperty(
            'rooms_for_rent',
          );
          expect(listing.rentalTerms).not.toHaveProperty('longRentDuration');
        }
        if (houseOffer) {
          expect(listing.houseOffer).toBe(houseOffer);
          const characteristics = visitor.locator('section').filter({
            has: visitor.getByRole('heading', {
              name: 'Характеристики',
              exact: true,
            }),
          });
          await expectRentalFacts(characteristics, [
            ['Что сдаётся', 'Часть дома'],
          ]);
        }
        if (commercialLeaseType) {
          expect(listing.property.attributes.commercial_property_type).toBe(
            'Офис',
          );
          expect(listing.commercialLeaseType).toBe(commercialLeaseType);
          const terms = visitor.locator('section').filter({
            has: visitor.getByRole('heading', {
              name: 'Условия аренды',
              exact: true,
            }),
          });
          await expectRentalFacts(terms, [['Вид аренды', 'Субаренда']]);
        }
      }
      if (rental) {
        await expect(heading.locator('..').locator('p.price')).toHaveText(
          rental.price,
        );
        const terms = visitor.locator('section').filter({
          has: visitor.getByRole('heading', {
            name: 'Условия аренды',
            exact: true,
          }),
        });
        await expectRentalFacts(terms, rental.facts);
      }
      const search =
        '/search?' +
        new URLSearchParams({
          definition: JSON.stringify({
            q: title,
            category,
            dealType,
            ...(category === 'room' && {
              ...(rentDuration && { longRentDuration: rentDuration }),
              attributes: {
                rooms_in_apartment: { in: [3] },
                ...(roomLongRental && { rooms_for_rent: { min: 1, max: 1 } }),
                room_area: { min: 16.5, max: 16.5 },
              },
            }),
            ...(category === 'parking' && { attributes: propertyAttributes }),
            ...(commercialType && {
              attributes: { commercial_property_type: commercialType },
            }),
            ...(houseOffer && { houseOffer }),
            ...(commercialLeaseType && {
              commercialLeaseTypes: [commercialLeaseType],
            }),
          }),
        });
      await expect(async () => {
        await visitor.goto(search);
        await expect(searchResult(visitor, path, title)).toBeVisible({
          timeout: 2000,
        });
      }).toPass({ timeout: 20000 });

      resetE2eRateLimits();
      await page.goto(listingsPath);
      await page.getByRole('button', { name: title, exact: true }).click();
      await expect(
        draft.getByText('Статус: Опубликовано', { exact: true }),
      ).toBeVisible();
      await draft
        .getByRole('button', { name: 'Действия: Управление публикацией' })
        .click(saveTimeout);
      page.once('dialog', (dialog) => dialog.accept());
      await draft
        .getByRole('button', { name: 'Перенести в архив', exact: true })
        .click(saveTimeout);
      await expect(
        draft.getByText('Статус: В архиве', { exact: true }),
      ).toBeVisible();
      expect((await visitor.request.get(path)).status()).toBe(404);
      await expect(async () => {
        await visitor.goto(search);
        await expect(
          visitor.getByRole('status', { name: 'Количество объявлений' }),
        ).toBeVisible({ timeout: 3000 });
        await expect(listingLinks(visitor, path)).toHaveCount(0);
      }).toPass({ timeout: 20000 });
    } finally {
      await staff.close();
      await guest.close();
    }
  });
}

if (process.env.RAUI_E2E_MATRIX === '1') {
  // Separate accounts and the same loopback stack as publication recovery tests.
  const matrixNames = {
    apartment: 'Квартира',
    room: 'Комната',
    aparthotel: 'Апартаменты',
    house: 'Дом/коттедж',
    townhouse: 'Таунхаус',
    land: 'Участок',
    commercial: 'Коммерческая недвижимость',
    parking: 'Гараж/парковка',
  };
  const matrixDeal = {
    sale: 'Продать',
    long_rent: 'Сдать надолго',
    short_rent: 'Сдать посуточно',
  };
  for (const category of Object.keys(
    matrixNames,
  ) as (keyof typeof matrixNames)[]) {
    for (const mode of Object.keys(matrixDeal) as (keyof typeof matrixDeal)[]) {
      const dwelling = !['land', 'commercial', 'parking'].includes(category);
      if (mode === 'short_rent' && !dwelling) continue;
      const testName = 'matrix ' + category + ' ' + mode;
      test(testName, async ({ page, browser }, info) => {
        const publish = process.env.RAUI_E2E_PUBLICATION_APPROVAL === '1';
        const longApartment = category === 'apartment' && mode === 'long_rent';
        const photoCount =
          longApartment && publish
            ? process.env.RAUI_E2E_VIEWPORT === '390'
              ? 21
              : process.env.RAUI_E2E_VIEWPORT === '320'
                ? 5
                : 14
            : publish && mode === 'long_rent'
              ? 14
              : 5;
        test.setTimeout(publish ? 220000 : 110000);
        const fixedWidth = Number(process.env.RAUI_E2E_VIEWPORT);
        if (fixedWidth)
          await page.setViewportSize({
            width: fixedWidth,
            height: fixedWidth === 320 ? 720 : fixedWidth === 390 ? 844 : 940,
          });
        page.setDefaultTimeout(11000);
        await login(
          page,
          scenarioAgentEmail(info.project.name, category + '-' + mode),
          'Кабинет риелтора',
        );
        await page.goto(creationPath);
        const form = page.locator('form.listing-wizard');
        const btn = (name: string) =>
          form.getByRole('button', { name, exact: true });
        if (mode !== 'sale') await btn('Сдать').click();
        await btn(matrixDeal[mode]).click();
        if (mode === 'short_rent')
          for (const no of [
            'Участок',
            'Коммерческая недвижимость',
            'Гараж/парковка',
          ])
            await expect(btn(no)).toHaveCount(0);
        if (mode !== 'sale')
          for (const no of ['Вторичное жильё', 'Новостройка'])
            await expect(btn(no)).toHaveCount(0);
        await btn(matrixNames[category]).click();
        if (mode === 'sale' && category === 'apartment')
          await btn('Вторичное жильё').click();
        if (category === 'commercial')
          await form
            .getByLabel(/Тип коммерческого помещения/)
            .selectOption({ label: 'Офис' });
        await btn('Указать адрес').click();
        await openManualAddress(form);
        await form
          .getByRole('combobox', { name: 'Регион', exact: true })
          .selectOption('moscow');
        for (const [label, value] of Object.entries({
          Адрес: apartmentSaleAddress,
          'Населённый пункт': 'Москва',
          Долгота: String(listingPoint.lon),
          Широта: String(listingPoint.lat),
        }))
          await form.getByLabel(label, { exact: true }).fill(value);
        await btn('К характеристикам').click();
        const field = (n: string) =>
          form
            .locator(
              'input[name="' +
                n +
                '"]:not([type=hidden]),select[name="' +
                n +
                '"]',
            )
            .first();
        const choose = async (n: string, v: string) => {
          const select = form.locator('select[name="' + n + '"]');
          if (await select.count()) await select.selectOption(v);
          else
            await form
              .locator('input[name="' + n + '"][value="' + v + '"] + span')
              .click();
        };
        await expect(field('area')).toBeVisible();
        await expect(field('area')).not.toHaveAttribute('aria-invalid', 'true');
        await form
          .getByRole('button', {
            name: /^(К фото и видео|Перейти к фотографиям)$/,
          })
          .click();
        await expect(field('area')).toHaveAttribute('aria-invalid', 'true');
        const house = category === 'house' || category === 'townhouse';
        await field('area').fill(
          (
            {
              land: '750',
              parking: '18',
              commercial: '86',
              house: '128',
              townhouse: '120',
            } as Record<string, string>
          )[category] ?? '48',
        );
        if (longApartment) {
          const rooms = form.getByRole('group', {
            name: 'Быстрый выбор количества комнат',
          });
          const roomValue = rooms.locator('input[name=rooms]');
          const exactCount = rooms.getByRole('spinbutton', {
            name: 'Точное количество комнат',
          });
          const pick = (name: string) =>
            rooms.getByRole('button', { name, exact: true });
          await expect(exactCount).toHaveCount(0);
          await expect(rooms.locator('button[aria-pressed=true]')).toHaveCount(
            0,
          );
          await field('floor').fill('5');
          await field('floors').fill('12');
          let previousId: string | undefined;
          for (const [label, value, file] of [
            ['Студия', '0', 'studio'],
            ['6+', '7', 'six-plus'],
            ['2', '2', 'normal'],
          ] as const) {
            await pick(label).click();
            if (label === '6+') {
              await expect(exactCount).toHaveValue('6');
              await exactCount.fill(value);
              await exactCount.blur();
            }
            await expect(roomValue).toHaveValue(value);
            if (label === 'Студия')
              await expect(
                form.locator('[name=apartment_layout]:enabled'),
              ).toHaveCount(0);
            const draftId = await savePublicationForm(page, form, {
              step: 2,
              title: '',
              price: '',
              area: '48',
              attributes: { rooms: value, floor: '5', floors: '12' },
            });
            if (previousId) expect(draftId).toBe(previousId);
            previousId = draftId;
            await page.goto(creationPath + '?draft=' + draftId);
            await expect(field('area')).toHaveValue('48', saveTimeout);
            await expect(roomValue).toHaveCount(1);
            await expect(roomValue).toHaveValue(value);
            await expect(pick(label)).toHaveAttribute('aria-pressed', 'true');
            await expect(
              rooms.locator('button[aria-pressed=true]'),
            ).toHaveCount(1);
            await expect(rooms.locator('input:visible')).toHaveCount(
              label === '6+' ? 1 : 0,
            );
            await expect(
              form.locator('[aria-invalid=true]:visible'),
            ).toHaveCount(0);
            if (label === '6+') await expect(exactCount).toHaveValue('7');
            await rooms.evaluate((el) =>
              window.scrollBy({
                top: el.getBoundingClientRect().top - 98,
                behavior: 'instant',
              }),
            );
            await expect(rooms).toBeInViewport({ ratio: 0.99 });
            expect(
              await page.evaluate(
                () => document.documentElement.scrollWidth - window.innerWidth,
              ),
            ).toBeLessThanOrEqual(1);
            if (process.env.RAUI_CAPTURE_WIZARD === '1')
              await page.screenshot({
                path: info.outputPath(
                  'rooms-' + file + '-' + fixedWidth + '.png',
                ),
                animations: 'disabled',
                scale: 'css',
              });
          }
          for (const key of [
            'apartment_layout',
            'ramp',
            'garbage_chute',
            'barrier',
            'car_free_yard',
            'bathtub',
            'shower',
            'landline',
          ]) {
            const target = form.locator('[name="' + key + '"]').first();
            const closed = target.locator(
              'xpath=ancestor::details[not(@open)][1]',
            );
            if (await closed.count())
              await closed.locator('summary').first().click();
            await choose(
              key,
              key === 'apartment_layout' ? 'Изолированная' : 'true',
            );
          }
        } else if (dwelling && category !== 'room')
          await form
            .getByRole('group', { name: 'Быстрый выбор количества комнат' })
            .getByRole('button', { name: house ? '4' : '2', exact: true })
            .click();
        if (dwelling && !house) await field('floor').fill('5');
        if (dwelling) await field('floors').fill(house ? '2' : '12');
        if (
          !longApartment &&
          (category === 'apartment' || category === 'aparthotel')
        )
          await field('kitchen_area').fill('9');
        if (house) await field('land_area').fill('600');
        if (category === 'room') {
          await field('rooms_in_apartment').fill('3');
          await field('room_area').fill('16');
        }
        if (category === 'parking') {
          await choose('parking_unit_type', 'parking_space');
          await choose('parking_facility_type', 'underground');
          await choose('parking_unit_type', 'garage');
          await expect(field('parking_facility_type')).toHaveCount(0);
        }
        if (category === 'commercial') {
          await choose('commercial_building_use', 'business_center');
          const power = field('commercial_power_kw');
          await expect(power).toHaveAttribute('inputmode', 'decimal');
          await power.fill('буквы');
          await expect(power).toBeEmpty();
          await power.fill('24,5');
          await expect(power).toHaveValue('24,5');
          await power.fill('15.5');
          await expect(power).toHaveValue('15,5');
          await power.pressSequentially('a');
          await expect(power).toHaveValue('15,5');
          await expect(field('commercial_workplaces')).toHaveAttribute(
            'placeholder',
            'Не указано',
          );
          const building = form.locator('details[data-section=building]');
          await expect(building).not.toHaveAttribute('open', '');
          await building.locator('summary').click();
          await choose('commercial_wall_material', 'Кирпич');
          await building.locator('summary').click();
        }
        if (category === 'land') {
          await choose('land_category', 'settlement');
          await choose('land_status', 'ИЖС');
        }
        if (!dwelling)
          await expect(
            form.locator('[name=rooms],[name=kitchen_area],[name=living_area]'),
          ).toHaveCount(0);
        if (mode !== 'sale')
          await expect(
            form.locator('[name=mortgage],[name=market]'),
          ).toHaveCount(0);
        const capture = async (step: string) => {
          for (const width of fixedWidth ? [fixedWidth] : [320, 390, 1280]) {
            await page.setViewportSize({
              width,
              height: width === 320 ? 720 : width === 390 ? 844 : 940,
            });
            await page.evaluate(() => {
              window.scrollTo({ top: 0, behavior: 'instant' });
              return document.fonts.ready.then(() => true);
            });
            await expect
              .poll(() =>
                page.evaluate(
                  () =>
                    document.documentElement.scrollWidth -
                    document.documentElement.clientWidth,
                ),
              )
              .toBeLessThanOrEqual(1);
            if (process.env.RAUI_CAPTURE_WIZARD === '1')
              await page.screenshot({
                path: info.outputPath(
                  [category, mode, step, width].join('-') + '.png',
                ),
                animations: 'disabled',
                scale: 'css',
              });
          }
        };
        await expect(form.locator('time')).toBeVisible(saveTimeout);
        await capture('parameters');
        const response = await createListingDraft(page, form);
        const payload = response.request().postDataJSON();
        expect(payload).not.toHaveProperty('price');
        expect(payload).not.toHaveProperty('title');
        expect(payload.dealType).toBe(mode);
        if (longApartment) {
          expect(payload.property.attributes).toMatchObject({
            rooms: 2,
            apartment_layout: 'Изолированная',
            ramp: true,
            garbage_chute: true,
            barrier: true,
            car_free_yard: true,
            bathtub: true,
            shower: true,
            landline: true,
          });
          expect(payload.property.attributes).not.toHaveProperty(
            'kitchen_area',
          );
        }
        if (category === 'commercial')
          expect(payload.property.attributes).toMatchObject({
            commercial_building_use: 'business_center',
            commercial_property_type: 'Офис',
            commercial_wall_material: 'Кирпич',
            commercial_power_kw: 15.5,
          });
        const id = (await response.json()).id;
        const draft = page.locator('#listing-editor');
        await expect(
          draft.getByRole('heading', {
            name: 'Фото и видео',
            exact: true,
            level: 1,
          }),
        ).toBeVisible(saveTimeout);
        await expect(
          draft
            .getByRole('region', { name: 'Планировка объекта' })
            .locator('input[type=file][data-media-kind=floor_plan]'),
        ).toHaveCount(1);
        await uploadDraftPhotos(page, draft, id, {
          previewAvailableOnStep: false,
          photoCount,
          singleBatch: longApartment,
        });
        if (
          info.project.use.isMobile &&
          process.env.RAUI_CAPTURE_WIZARD === '1'
        )
          await page.screenshot({
            path: info.outputPath(
              [category, mode, 'photos', page.viewportSize()!.width].join('-') +
                '.png',
            ),
            animations: 'disabled',
            scale: 'css',
          });
        await draft
          .getByRole('button', { name: 'Далее к описанию', exact: true })
          .click();
        const description = draft.getByLabel('Описание', { exact: true });
        await expect(description).toHaveAttribute('maxlength', '3000');
        const generate = draft.getByRole('button', {
          name: 'Сгенерировать описание',
        });
        await expect(generate).toBeEnabled();
        expect(
          await description.evaluate(
            (element) => element.getBoundingClientRect().bottom,
          ),
        ).toBeLessThanOrEqual((await generate.boundingBox())!.y + 1);
        await generate.click();
        await expect(description).not.toHaveValue('', saveTimeout);
        await expect(draft.getByLabel('Название', { exact: true })).toBeEmpty();
        const opening =
          mode === 'sale'
            ? 'Продаётся'
            : mode === 'short_rent'
              ? 'Сдаётся посуточно'
              : 'Сдаётся';
        const generatedDescription = await description.inputValue();
        {
          const v = generatedDescription;
          expect(v.startsWith(opening + ' ')).toBe(true);
          if (mode !== 'short_rent') expect(v).not.toContain('посуточно');
          expect(v).not.toMatch(mode === 'sale' ? /сда[ёю]/iu : /прода[ёю]/iu);
        }
        await capture('description');
        await draft
          .getByRole('button', { name: 'К цене и условиям', exact: true })
          .click();
        const price = draft.getByLabel(/^Цена, ₽/).first();
        await expect(price).toBeEditable(saveTimeout);
        await expect(price).not.toHaveAttribute('aria-invalid', 'true');
        await expect(price).toHaveAttribute('inputmode', 'numeric');
        await expect(
          page.getByRole('button', { name: 'Предпросмотр', exact: true }),
        ).toBeVisible();
        await expect(
          draft.getByRole('button', { name: 'Создать ещё объявление' }),
        ).toHaveCount(0);
        await expect(
          draft.locator('[data-listing-section="preview"]:visible'),
        ).toHaveCSS('position', longApartment ? 'sticky' : 'static');
        await expect(
          draft
            .locator('input:visible,select:visible,textarea:visible')
            .evaluateAll((nodes) =>
              nodes
                .filter((el) => getComputedStyle(el).fontSize !== '16px')
                .map((el) => el.getAttribute('name')),
            ),
        ).resolves.toEqual([]);
        await price.fill(
          mode === 'sale'
            ? '12300000'
            : mode === 'long_rent'
              ? '92000'
              : '4900',
        );
        if (category === 'apartment') {
          if (mode === 'sale') {
            await expect(
              draft.getByRole('group', { name: 'Собственников' }),
            ).toBeVisible();
            await expect(
              draft.getByText('Срок владения', { exact: true }),
            ).toBeVisible();
          } else {
            await expect(
              draft.getByRole('group', { name: 'Собственников' }),
            ).toHaveCount(0);
            await expect(
              draft.getByText('Срок владения', { exact: true }),
            ).toHaveCount(0);
          }
          await expect(
            draft.locator('select[name=longRentDuration]'),
          ).toHaveCount(mode === 'long_rent' ? 1 : 0);
          await expect(draft.locator('input[name=minimumNights]')).toHaveCount(
            mode === 'short_rent' ? 1 : 0,
          );
        }
        const nightlyTerms = {
          minimumNights: 2,
          guestCapacity: 4,
          checkInTime: '15:00',
          checkOutTime: '11:00',
          availableFrom: '2027-05-10',
          availableUntil: '2027-05-18',
        };
        const condition = (name: string) =>
          draft.locator('[name="' + name + '"]');
        const cards = draft.locator('[data-card]');
        const section = (name: string) =>
          draft.locator('[data-card="' + name + '"]');
        const openSection = async (name: string) => {
          const elem = section(name);
          if (!(await elem.evaluate((el) => (el as HTMLDetailsElement).open)))
            await elem.locator('summary').click();
        };
        if (longApartment) {
          await expect(draft.locator('[data-price-actions]')).toHaveCSS(
            'position',
            'sticky',
          );
          await expect(
            draft.locator('[data-price-actions] button'),
          ).toHaveCount(2);
          await expect(
            draft.getByRole('button', {
              name: /^Сохранить( изменения| и выйти)?$/,
            }),
          ).toHaveCount(1);
          await expect(draft.locator('[data-card][open]')).toHaveCount(0);
          await expect(draft.locator('[data-card]')).toHaveCount(4);
          await expect(
            draft.locator('[name=utilitiesIncluded][aria-invalid=true]'),
          ).toHaveCount(0);
          await expect(draft.locator('[name=utilitiesIncluded]')).toHaveCount(
            3,
          );
          await openSection('Правила проживания');
          await openSection('Залог и предоплата');
        }
        const mobileTerms =
          info.project.name === 'ios-webkit' ||
          info.project.name === 'android-chromium';
        if (mobileTerms && mode !== 'sale') {
          const policy = draft.getByRole('group', { name: 'Можно с детьми' });
          const yes = policy.getByRole('button', { name: 'Да', exact: true });
          const no = policy.getByRole('button', { name: 'Нет', exact: true });
          for (const option of [yes, no]) {
            await option.tap();
            await expect(option).toHaveAttribute('aria-pressed', 'true');
            await expect(option).toHaveCSS('color', 'rgb(255, 255, 255)');
            await expect(option).toHaveCSS(
              'background-color',
              'rgb(22, 91, 216)',
            );
            await expect(option).toHaveCSS('height', '44px');
          }
          await expect(yes).toHaveAttribute('aria-pressed', 'false');
          await expect(condition('deposit')).toHaveCSS('height', '48px');
          await expect(price).toHaveAttribute('inputmode', 'numeric');
          await expect(
            draft.locator('[data-listing-section="preview"]:visible'),
          ).toHaveCSS('gap', longApartment ? '8px' : '12px');
        }
        if (mode !== 'short_rent')
          await expect(
            draft.locator(
              '[name=checkInTime],[name=checkOutTime],[name=minimumNights],[name=guestCapacity]',
            ),
          ).toHaveCount(0);
        if (mode === 'sale') {
          await expect(
            draft.locator(
              '[name=deposit],[name=longRentDuration],[name=commercialLeaseType]',
            ),
          ).toHaveCount(0);
          if (dwelling)
            await draft.locator('select[name=saleType]').selectOption('direct');
          else await expect(draft.locator('[name=saleType]')).toHaveCount(0);
        } else {
          await expect(
            draft.locator(
              '[name=saleType],[name=ownershipPeriod],[name=ownerCount]',
            ),
          ).toHaveCount(0);
          await expect(
            draft.getByText('Возможен торг', { exact: true }),
          ).toHaveCount(0);
          if (category === 'commercial') {
            await draft
              .locator('select[name=commercialLeaseType]')
              .selectOption('sublease');
            await draft
              .locator('select[name=commercialVat]')
              .selectOption('included');
            await draft
              .locator('select[name=commercialExpenses]')
              .selectOption('separate');
            await draft
              .locator('input[name=commercialExpenseAmount]')
              .fill('6500');
          }
          if (mode === 'long_rent' && dwelling) {
            const included = draft.getByRole('button', {
              name: 'Включены в стоимость',
              exact: true,
            });
            await expect(included).toHaveAttribute('aria-pressed', 'false');
            if (mobileTerms) {
              await page
                .getByRole('button', { name: 'Предпросмотр', exact: true })
                .tap();
              await expect(included).toBeFocused();
              await expect(included).toHaveAttribute('aria-invalid', 'true');
              if (longApartment) {
                const help = page.getByText(
                  'Укажите, как оплачиваются коммунальные платежи.',
                  { exact: true },
                );
                await expect(help).toHaveCount(1);
                await expect(
                  draft.locator(
                    '[data-required-card]:has([name=utilitiesIncluded])',
                  ),
                ).toContainText(
                  'Укажите, как оплачиваются коммунальные платежи.',
                );
              }
            }
            await included.click();
            await expect(
              page.getByText(
                'Укажите, как оплачиваются коммунальные платежи.',
                { exact: true },
              ),
            ).toHaveCount(0);
            if (category === 'apartment') {
              const meters = draft.getByRole('button', {
                name: 'Арендатор платит по счётчикам',
                exact: true,
              });
              const full = draft.getByRole('button', {
                name: 'Арендатор оплачивает всю квитанцию',
                exact: true,
              });
              for (const choice of [full, included, meters]) {
                await choice.click();
                await expect(choice).toHaveAttribute('aria-pressed', 'true');
                await expect(
                  draft.locator('[name=utilitiesIncluded][aria-pressed=true]'),
                ).toHaveCount(1);
              }
              await openSection('Срок и заселение');
              await condition('longRentDuration').selectOption(
                'year_or_longer',
              );
              const vacancy = condition('vacantFrom');
              await expect(vacancy).toHaveAttribute(
                'placeholder',
                'Свободна сейчас',
              );
              await vacancy.pressSequentially('29022028');
              await expect(vacancy).toHaveValue('29.02.2028');
              await vacancy.clear();
              await expect(vacancy).toBeEmpty();
              await vacancy.pressSequentially('01032027');
              await expect(vacancy).toHaveValue('01.03.2027');
              await openSection('Комиссия и бонус');
              await expect(
                draft.getByRole('button', { name: 'Платит собственник' }),
              ).toHaveCount(0);
              await draft
                .getByRole('button', { name: '4 месяца и более' })
                .click();
              await condition('rentalPartnerBonusPercent').fill('12');
              await draft
                .getByRole('button', {
                  name: 'Платит арендатор',
                  exact: true,
                })
                .click();
              await draft
                .getByRole('button', { name: '50%', exact: true })
                .click();
              await expect(condition('commission')).toHaveValue('50');
              await expect(draft.getByText(/В рублях.*46\s000/)).toBeVisible();
              if (process.env.RAUI_CAPTURE_WIZARD === '1') {
                await condition('commission').evaluate((node) =>
                  node.scrollIntoView({ block: 'center' }),
                );
                await page.screenshot({
                  animations: 'disabled',
                  scale: 'css',
                  path: info.outputPath(
                    [category, mode, 'commission', fixedWidth].join('-') +
                      '.png',
                  ),
                });
              }
            }
          }
          if (mode === 'short_rent') {
            await expect(
              draft.getByLabel('Цена, ₽ за сутки', { exact: true }),
            ).toBeVisible();
            await expect(condition('commissionPayer')).toHaveCount(0);
            await expect(condition('utilitiesIncluded')).toHaveCount(0);
            await expect(condition('longRentDuration')).toHaveCount(0);
            for (const [key, tooLarge] of [
              ['minimumNights', '366'],
              ['guestCapacity', '10000'],
            ] as const) {
              const quantity = condition(key);
              await expect(quantity).toHaveAttribute('type', 'text');
              await expect(quantity).toHaveAttribute('inputmode', 'numeric');
              for (const invalid of [
                '0',
                '1.5',
                '-2',
                '1e2',
                'нет',
                tooLarge,
              ]) {
                await quantity.fill(invalid);
                await expect(quantity).toHaveValue('');
              }
              await quantity.fill('1');
              await expect(quantity).toHaveValue('1');
            }
            for (const [name, value] of Object.entries(nightlyTerms)) {
              if (name === 'checkInTime' || name === 'checkOutTime') {
                await expect(condition(name).locator('option')).toHaveCount(49);
                await condition(name).selectOption(String(value));
              } else await condition(name).fill(String(value));
            }
            if (mobileTerms) {
              for (const [label, name] of [
                ['ночей', 'minimumNights'],
                ['гостей', 'guestCapacity'],
              ] as const) {
                const next = draft.getByRole('button', {
                  name: 'Увеличить количество ' + label,
                });
                await expect(next).toHaveCSS('height', '44px');
                await next.tap();
                await expect(condition(name)).toHaveValue(
                  String(nightlyTerms[name] + 1),
                );
                await draft
                  .getByRole('button', {
                    name: 'Уменьшить количество ' + label,
                  })
                  .tap();
                await expect(condition(name)).toHaveValue(
                  String(nightlyTerms[name]),
                );
              }
            }
          }
        }
        const ownership = 'От 3 до 5 лет';
        const deposit = mode === 'short_rent' ? 5000 : 46000;
        if (category === 'apartment') {
          if (mode === 'sale')
            await draft
              .getByRole('button', { name: ownership, exact: true })
              .click();
          else {
            await condition('deposit').fill(String(deposit));
            await expect(condition('deposit')).toHaveAttribute(
              'inputmode',
              'numeric',
            );
          }
        }
        if (category === 'apartment' && mode === 'sale')
          await expect(
            draft.locator('output[aria-label="Количество собственников"]'),
          ).toHaveText('Не указано');
        if (longApartment) {
          await expect(
            section('Срок и заселение').locator('small').first(),
          ).toHaveText('2/2');
          await expect(
            section('Залог и предоплата').locator('summary small'),
          ).toHaveText('2/2');
          for (const row of await cards.all())
            if (await row.evaluate((el) => (el as HTMLDetailsElement).open))
              await row.locator('summary').click();
          await price.evaluate((el) =>
            el.scrollIntoView({ block: 'center', behavior: 'instant' }),
          );
          const take = async (name: string) => {
            await expect
              .poll(() =>
                page.evaluate(
                  () =>
                    document.documentElement.scrollWidth - window.innerWidth,
                ),
              )
              .toBeLessThanOrEqual(1);
            if (process.env.RAUI_CAPTURE_WIZARD === '1')
              await page.screenshot({
                path: info.outputPath(name + '-' + fixedWidth + '.png'),
                animations: 'disabled',
                scale: 'css',
              });
          };
          const focusRow = async (target: Locator, gap: number) => {
            await target.evaluate(
              (el, gap) =>
                window.scrollBy({
                  top: el.getBoundingClientRect().top - gap,
                  behavior: 'instant',
                }),
              gap,
            );
          };
          await focusRow(
            draft.locator('[data-required-card]:has([name=price])'),
            18,
          );
          await take('rent-cards');
          await openSection('Залог и предоплата');
          await openSection('Срок и заселение');
          await focusRow(section('Залог и предоплата'), 18);
          await take('rent-dates');
          for (const name of ['deposit', 'longRentDuration', 'vacantFrom']) {
            const input = condition(name);
            const footer = draft.locator('[data-price-actions]');
            await input.evaluate((el) =>
              el.scrollIntoView({ block: 'center', behavior: 'instant' }),
            );
            await input.focus();
            const r = (await input.boundingBox())!;
            expect(r.y).toBeGreaterThanOrEqual(0);
            expect(r.y + r.height).toBeLessThanOrEqual(
              (await footer.boundingBox())!.y,
            );
            expect(
              await input.evaluate((el) => {
                const r = el.getBoundingClientRect();
                return [r.top + 3, r.bottom - 3].every(
                  (y) =>
                    document.elementFromPoint(r.left + r.width / 2, y) === el,
                );
              }),
            ).toBe(true);
          }
          await openSection('Комиссия и бонус');
          await focusRow(section('Комиссия и бонус'), 18);
          await take('rent-commission');
        }
        await capture('terms');
        if (category === 'apartment' && mode !== 'sale') {
          const depositInput = condition('deposit');
          await depositInput.evaluate((el) => {
            (el as HTMLInputElement).blur();
            window.scrollBy({
              top: el.getBoundingClientRect().top - window.innerHeight + 16,
              behavior: 'instant',
            });
          });
          await depositInput.focus();
          await expect
            .poll(() =>
              depositInput.evaluate((el) => {
                const rect = el.getBoundingClientRect();
                return [rect.top + 4, rect.bottom - 4].every(
                  (y) =>
                    document.elementFromPoint(rect.left + rect.width / 2, y) ===
                    el,
                );
              }),
            )
            .toBe(true);
          const presets = draft.getByRole('group', { name: 'Размер залога' });
          await expect(presets).toBeInViewport({ ratio: 0.99 });
          const boundary = (await draft
            .locator('[data-listing-section="preview"]:visible')
            .boundingBox())!.y;
          const group = (await presets.boundingBox())!;
          expect(group.y + group.height).toBeLessThanOrEqual(boundary - 10);
          if (process.env.RAUI_CAPTURE_WIZARD === '1')
            await page.screenshot({
              path: info.outputPath(
                [category, mode, 'deposit', fixedWidth].join('-') + '.png',
              ),
              animations: 'disabled',
              scale: 'css',
            });
          if (process.env.RAUI_TERMS_TABLET_CHECK === '1') {
            const baseViewport = page.viewportSize()!;
            const footer = draft.locator(
              '[data-listing-section="preview"]:visible',
            );
            for (const [width, height] of [
              [fixedWidth, 368],
              [768, 1024],
              [1280, 920],
            ]) {
              await page.setViewportSize({ width: width!, height: height! });
              await page.emulateMedia({
                colorScheme: width === 768 ? 'dark' : 'light',
              });
              await depositInput.evaluate((el) => {
                el.scrollIntoView({ block: 'center', behavior: 'instant' });
                (el as HTMLInputElement).focus();
              });
              await expect(depositInput).toBeInViewport({ ratio: 0.98 });
              await expect(presets).toBeInViewport({ ratio: 0.98 });
              await expect(footer).toHaveCSS('position', 'static');
              expect(
                await page.evaluate(
                  () =>
                    document.documentElement.scrollWidth <=
                    window.innerWidth + 1,
                ),
              ).toBe(true);
              await page.screenshot({
                path: info.outputPath(
                  [category, mode, 'compact', width, height].join('-') + '.png',
                ),
                animations: 'disabled',
                scale: 'css',
              });
            }
            await page.setViewportSize(baseViewport);
            await page.emulateMedia({ colorScheme: 'light' });
          }
        }
        const lastControl = draft
          .locator('[data-listing-section="price"]:visible')
          .locator('input:visible,select:visible,button:visible')
          .last();
        await lastControl.evaluate((el) =>
          el.scrollIntoView({ block: 'end', behavior: 'instant' }),
        );
        await expect(lastControl).toBeInViewport({ ratio: 0.99 });
        const bar = draft.locator('[data-listing-section="preview"]:visible');
        const rect = (await lastControl.boundingBox())!;
        expect(rect.y + rect.height).toBeLessThanOrEqual(
          (await bar.boundingBox())!.y,
        );
        await bar.evaluate((el) => {
          window.scrollBy({
            top:
              el.parentElement!.getBoundingClientRect().bottom -
              window.innerHeight +
              20,
            behavior: 'instant',
          });
        });
        for (const label of ['Сохранить', 'Предпросмотр'])
          await expect(
            bar.getByRole('button', { name: label, exact: true }),
          ).toBeInViewport({ ratio: 0.99 });
        if (
          category === 'apartment' &&
          mode !== 'sale' &&
          process.env.RAUI_CAPTURE_WIZARD === '1'
        )
          await page.screenshot({
            path: info.outputPath(
              [category, mode, 'end', fixedWidth].join('-') + '.png',
            ),
            animations: 'disabled',
            scale: 'css',
          });
        let preview: Locator;
        if (category === 'apartment') {
          const button = 'Предпросмотр';
          await page.getByRole('button', { name: button, exact: true }).click();
          preview = page.getByRole('region', {
            name: 'Сохранённые данные объявления',
            exact: true,
          });
        } else {
          await draft
            .getByRole('button', { name: 'Сохранить', exact: true })
            .click();
          preview = await openDraftPreview(page, draft);
        }
        await expect(preview).toBeVisible();
        await expect(
          page.getByText('Шаг 8 из 8', { exact: true }),
        ).toBeVisible();
        const toModeration = page.getByRole('button', {
          name: 'Отправить на модерацию',
          exact: true,
        });
        await expect(toModeration).toBeEnabled();
        await toModeration.scrollIntoViewIfNeeded();
        await expect(toModeration).toBeInViewport({ ratio: 0.99 });
        await capture('preview');
        const generatedTitle = await preview
          .getByRole('heading', { level: 3 })
          .first()
          .innerText();
        expect(generatedTitle.trim()).not.toMatch(
          /^$|Черновик|Добавьте название/,
        );
        if (mode === 'short_rent') {
          const facts = preview.locator('dl[aria-label="Условия аренды"]');
          for (const [label, value] of [
            ['Время заезда', nightlyTerms.checkInTime],
            ['Время выезда', nightlyTerms.checkOutTime],
          ] as const) {
            const row = facts.locator('div').filter({ hasText: label });
            await expect(row.locator('dd')).toHaveText(value);
          }
        }
        const stored = await page.request.get('/api/v1/listings/' + id);
        const saved = await stored.json();
        const expectedPrice =
          mode === 'sale' ? 12300000 : mode === 'long_rent' ? 92000 : 4900;
        expect(Number(saved.price)).toBe(expectedPrice);
        expect(saved).toMatchObject({
          id,
          deal_type: mode,
          title: '',
          description: generatedDescription,
          status: 'draft',
          ...(mode === 'short_rent' ? { terms: nightlyTerms } : {}),
          ...(mode === 'long_rent' && category === 'commercial'
            ? {
                terms: {
                  commercialLeaseType: 'sublease',
                  commercialVat: 'included',
                  commercialExpenseAmount: 6500,
                },
              }
            : {}),
        });
        if (category === 'apartment') {
          expect(saved.terms).toMatchObject(
            mode === 'sale'
              ? { saleType: 'direct', ownershipPeriod: ownership }
              : { deposit },
          );
          // Resume the same ID from inventory without replacing the wizard's step 8.
          if (longApartment) {
            expect(saved.terms).toMatchObject({
              longRentDuration: 'year_or_longer',
              vacantFrom: '2027-03-01',
              prepayment: '4 месяца и более',
              utilitiesByMeter: true,
              commission: 50,
              rentalPartnerBonusPercent: 12,
            });
            expect(saved.terms.utilitiesFullBill).not.toBe(true);
          }
          const inventory = await page.context().newPage();
          if (fixedWidth) await inventory.setViewportSize(page.viewportSize()!);
          await inventory.goto(listingsPath);
          await inventory
            .getByRole('button', {
              name: 'Продолжить: ' + apartmentSaleAddress,
              exact: true,
            })
            .click(saveTimeout);
          const editor = inventory.locator('#listing-editor');
          await expect(
            editor.getByLabel('Описание', { exact: true }),
          ).toHaveValue(generatedDescription, saveTimeout);
          await expect(
            editor.getByLabel('Название', { exact: true }),
          ).toBeEmpty();
          const reopened = editor.getByLabel(/^Цена, ₽/).first();
          await expect(reopened).toHaveValue(/\d/, saveTimeout);
          if (longApartment) await expect(reopened).toHaveValue('92 000');
          expect(
            Number(
              (await reopened.inputValue())
                .replace(/\s/g, '')
                .replace(',', '.'),
            ),
          ).toBe(expectedPrice);
          const details = editor
            .locator('details:not([open]) > summary')
            .filter({ hasText: 'Условия сделки' });
          if (await details.count()) await details.click();
          if (longApartment) {
            await expect(editor.locator('[name=vacantFrom]')).toHaveValue(
              '01.03.2027',
            );
            await expect(
              editor.getByRole('button', {
                name: 'Арендатор платит по счётчикам',
              }),
            ).toHaveAttribute('aria-pressed', 'true');
            await expect(
              editor.locator('[name=rentalPartnerBonusPercent]'),
            ).toHaveValue('12');
            await expect(editor.locator('[name=commission]')).toHaveValue('50');
          }
          if (mode === 'sale') {
            await expect(editor.locator('[name=saleType]')).toHaveValue(
              'direct',
            );
            await expect(
              editor.getByRole('button', { name: ownership, exact: true }),
            ).toHaveAttribute('aria-pressed', 'true');
          } else {
            expect(
              Number(
                (await editor.locator('[name=deposit]').inputValue()).replace(
                  /\s/g,
                  '',
                ),
              ),
            ).toBe(deposit);
            if (mode === 'short_rent')
              for (const [key, value] of Object.entries(nightlyTerms))
                await expect(
                  editor.locator('[name="' + key + '"]'),
                ).toHaveValue(String(value));
          }
          await inventory.close();
        }
        await submitReviewedDraft(page, draft, id);
        expect(
          await (await page.request.get('/api/v1/listings/' + id)).json(),
        ).toMatchObject({
          id,
          status: 'moderation',
          title: generatedTitle,
          ...(mode === 'short_rent' ? { terms: nightlyTerms } : {}),
        });
        if (publish) {
          await page.screenshot({
            path: info.outputPath('moderation-' + mode + '.png'),
            scale: 'css',
            animations: 'disabled',
          });
          const staff = await browser.newContext();
          const guest = await browser.newContext({
            viewport: page.viewportSize(),
          });
          try {
            const visitor = await guest.newPage();
            const path = '/listings/' + id;
            expect((await visitor.request.get(path)).status()).toBe(404);
            await approveListing(
              await staff.newPage(),
              id,
              generatedTitle,
              undefined,
              photoCount,
            );
            expect((await visitor.goto(path))?.status()).toBe(200);
            await expect(
              visitor.getByRole('heading', {
                level: 1,
                name: generatedTitle,
                exact: true,
              }),
            ).toBeVisible();
            const pub = await visitor.request.get(
              '/api/v1/listings/' + id + '/public',
            );
            expect(pub.status()).toBe(200);
            const published = await pub.json();
            expect(published).toMatchObject({
              id,
              title: generatedTitle,
              dealType: mode,
              description: generatedDescription,
            });
            expect(Number(published.price)).toBe(expectedPrice);
            expect(published.media).toHaveLength(photoCount);
            if (longApartment) {
              expect(JSON.stringify(published)).not.toContain(
                'rentalPartnerBonusPercent',
              );
              expect(JSON.stringify(published)).toContain('2027-03-01');
            }
            await visitor.screenshot({
              path: info.outputPath('published-' + mode + '.png'),
              scale: 'css',
              animations: 'disabled',
            });
          } finally {
            await guest.close();
            await staff.close();
          }
        }
      });
    }
  }
}

test('guest and unverified seller cannot use publication controls', async ({
  page,
}) => {
  const submit = page.getByRole('button', {
    name: /^(К фото и видео|Перейти к фотографиям)$/,
  });
  await page.goto(listingsPath);
  await expect(submit).toHaveCount(0);
  await page.goto(creationPath);
  await expect(submit).toHaveCount(0);
  expect((await page.request.get('/api/v1/listings')).status()).toBe(401);
  await login(page, 'unverified@e2e.test');
  for (const path of [listingsPath, creationPath]) {
    await page.goto(path);
    await expect(
      page.getByRole('link', { name: 'подтвердите почту', exact: true }),
    ).toHaveAttribute('href', '/account?section=contacts#verify-email');
    await expect(submit).toHaveCount(0);
  }
});
