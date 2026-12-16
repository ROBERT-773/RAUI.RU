import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import AgentPublicProfile from './agent-public-profile';
import { api, ApiError } from '../lib/client';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
const request = vi.mocked(api);
const personal = 'v1/search/professional-profile';
const company = personal + '/agency/organization';
const profile = {
  id: 'professional',
  name: 'Анна',
  regionCodes: ['moscow'],
  published: false,
  imageId: null as string | null,
};
const regions = { items: [{ code: 'moscow', name: 'Москва' }] };

test('a failed profile read can be retried without saving or reloading the cabinet', async () => {
  let attempts = 0;
  request.mockImplementation(async (route) => {
    if (route === 'v1/regions') return regions;
    if (++attempts === 1) throw new ApiError('offline', 503);
    return { profile };
  });
  show();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Повторить загрузку' }),
  );
  expect(await screen.findByRole('textbox', { name: 'О себе' })).toBeTruthy();
  expect(attempts).toBe(2);
  expect(request.mock.calls.some(([, method]) => method === 'PATCH')).toBe(
    false,
  );
});

test('conflicting writes keep the draft until explicit reload and never repeat the write', async () => {
  const profileVersion = 'a'.repeat(64);
  let edited = false;
  request.mockImplementation(async (route, method) => {
    if (route === 'v1/regions') return regions;
    if (method === 'PATCH') {
      edited = true;
      throw new ApiError('conflict', 409);
    }
    return {
      profile: {
        ...profile,
        profileVersion,
        about: edited ? 'Сохранённая версия' : '',
      },
    };
  });
  show();
  const text = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'О себе',
  });
  fireEvent.change(text, { target: { value: 'Локальный текст' } });
  const pending = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(pending);
  expect(pending.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
  const refresh = await screen.findByRole('button', {
    name: 'Загрузить сохранённую версию',
  });
  expect(text.value).toBe('Локальный текст');
  fireEvent.click(refresh);
  expect(await screen.findByDisplayValue('Сохранённая версия')).toBeTruthy();
  const pristine = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(pristine);
  expect(pristine.defaultPrevented).toBe(false);
  expect(
    request.mock.calls
      .filter(([, method]) => method === 'PATCH')
      .map(([, , data]) => data),
  ).toEqual([
    expect.objectContaining({ expectedProfileVersion: profileVersion }),
  ]);
});

test('a failed read of the saved portrait can be retried without another upload', async () => {
  request.mockImplementation(async (route) =>
    route === 'v1/regions'
      ? regions
      : { profile: { ...profile, imageId: 'stored-image' } },
  );
  show();
  const portrait = await screen.findByAltText('Фото агента');
  fireEvent.error(portrait);
  expect(screen.queryByAltText('Фото агента')).toBeNull();
  const calls = request.mock.calls.length;
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку фото' }),
  );
  expect(
    (await screen.findByAltText('Фото агента')).getAttribute('src'),
  ).toContain('stored-image');
  expect(request.mock.calls).toHaveLength(calls + 1);
  expect(request).toHaveBeenLastCalledWith(personal);
});

test('retry picks up the latest image only, without synchronizing unrelated fields', async () => {
  let first = true;
  request.mockImplementation(async (route) => {
    if (route === 'v1/regions') return regions;
    const imageId = first ? 'previous' : 'current';
    first = false;
    return { profile: { ...profile, imageId, about: 'Описание с сервера' } };
  });
  show();
  const portrait = await screen.findByAltText('Фото агента');
  const text = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'О себе',
  });
  fireEvent.change(text, { target: { value: 'Мой черновик' } });
  fireEvent.error(portrait);
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку фото' }),
  );
  expect(imageSource(await screen.findByAltText('Фото агента'))).toBe(
    '/api/' + personal + '/image/current',
  );
  expect(text.value).toBe('Мой черновик');
  expect(request.mock.calls.some(([, method]) => method === 'PUT')).toBe(false);
});

test('a publication recheck must not pair stale form fields with a newer revision', async () => {
  const profileVersion = 'c'.repeat(64);
  let changed = false;
  request.mockImplementation(async (route, method) => {
    if (route === 'v1/regions') return regions;
    if (route === personal + '/publication') {
      changed = true;
      throw new ApiError('offline', 503);
    }
    if (method === 'PATCH') throw new ApiError('conflict', 409);
    return {
      profile: {
        ...profile,
        about: changed ? 'Другая вкладка' : 'Моя версия',
        profileVersion: changed ? 'd'.repeat(64) : profileVersion,
        published: changed,
        imageId: 'portrait',
      },
    };
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Опубликовать' }));
  expect(await screen.findByText('Профиль уже опубликован.')).toBeTruthy();
  expect(request).toHaveBeenCalledWith(
    personal + '/publication',
    'PATCH',
    {
      published: true,
      expectedImageId: 'portrait',
      expectedProfileVersion: profileVersion,
    },
    { requireSession: true },
  );
  expect(screen.getByDisplayValue('Моя версия')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      personal,
      'PATCH',
      expect.objectContaining({ expectedProfileVersion: profileVersion }),
    ),
  );
  expect(
    await screen.findByRole('button', { name: 'Загрузить сохранённую версию' }),
  ).toBeTruthy();
});

const png = () =>
  new File([new Uint8Array([1, 2, 3])], 'портрет.png', { type: 'image/png' });
function imageSource(element: HTMLElement) {
  const image = new URL(element.getAttribute('src') ?? '', location.href);
  expect(image.origin).toBe(location.origin);
  return image.pathname + image.search + image.hash;
}
function show(agency = false) {
  const result = render(
    agency ? (
      <AgentPublicProfile agencyId="organization" />
    ) : (
      <AgentPublicProfile />
    ),
  );
  fireEvent.click(
    screen.getByText(
      agency ? 'Публичный профиль агентства' : 'Публичный профиль агента',
    ),
  );
  return result;
}
const choose = (file: File) =>
  fireEvent.change(
    screen.getByLabelText(/^Выбрать (другое фото|фото|логотип)$/),
    {
      target: { files: [file] },
    },
  );
beforeEach(() => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({
      width: 900,
      height: 600,
      close: vi.fn(),
    })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    (callback) =>
      callback(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })),
  );
});
afterEach(() => {
  cleanup();
  request.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('compact profile keeps help text outside interactive disclosure headers', async () => {
  request.mockImplementation(async (path) => {
    if (path === personal) return { profile: null };
    if (path === 'v1/regions') return regions;
    throw Error(path);
  });
  const { container } = render(
    <AgentPublicProfile expanded initialName="Анна" />,
  );
  await screen.findByText('Видимость и сообщения');
  expect(container.querySelector('summary :is(button, a, input)')).toBeNull();
  const summary = screen.getByText('Услуги', { selector: 'summary' });
  fireEvent.click(summary);
  expect(summary.closest('details')?.open).toBe(true);
  expect(summary.nextElementSibling?.textContent).toContain(
    'Отметьте услуги, которые оказываете',
  );
});

test('a PDF stays in the owner cabinet until its individual visibility setting is saved', async () => {
  const certificate = '92c9ce99-fa71-4b6b-8f18-af71f1bb3286';
  const title = 'Диплом о квалификации';
  const route = personal + '/certificates';
  const document = {
    id: certificate,
    mediaType: 'application/pdf',
    title,
    published: false,
  };
  request.mockImplementation(async (path, method, data) => {
    if (path === 'v1/regions') return regions;
    if (path === personal) return { profile: { ...profile, published: true } };
    if (path === route && method === 'POST') return document;
    if (path === route + '/' + certificate && method === 'PATCH')
      return { ...document, ...(data as object) };
    if (path === route + '/' + certificate && method === 'DELETE')
      return { removed: true };
    throw Error(path);
  });
  show();
  const input = await screen.findByLabelText('Фото или PDF');
  fireEvent.change(screen.getByLabelText('Название документа'), {
    target: { value: title },
  });
  const file = new File(['%PDF-1.7'], 'scan.pdf');
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.submit(input.closest('form')!);
  await screen.findByText('Документ сохранён в кабинете.');
  expect(request).toHaveBeenCalledWith(
    route,
    'POST',
    {
      filename: 'scan.pdf',
      mime: 'application/pdf',
      base64: 'JVBERi0xLjc=',
      title,
    },
    { requireSession: true },
  );
  const documentLink = screen.getByRole('link', { name: title });
  expect(documentLink.getAttribute('href')).toBe(
    '/api/' + route + '/' + certificate,
  );
  expect(documentLink.getAttribute('download')).toBe('certificate.pdf');
  expect(screen.getByText('PDF · Виден в кабинете')).toBeTruthy();
  const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Показывать документ «' + title + '» в публичном профиле',
  });
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  await screen.findByText('PDF · В публичном профиле');
  expect(checkbox.checked).toBe(true);
  fireEvent.click(checkbox);
  await screen.findByText('PDF · Виден в кабинете');
  expect(checkbox.checked).toBe(false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Удалить документ «' + title + '»' }),
  );
  await screen.findByText('Документ удалён.');
  expect(screen.queryByRole('link', { name: title })).toBeNull();
  expect(
    request.mock.calls.some(
      ([, method, data]) =>
        method === 'PATCH' &&
        (data as { published?: boolean }).published === false,
    ),
  ).toBe(true);
});

test.each([false, true])(
  'saving rating visibility keeps a public profile published (agency=%s)',
  async (agency) => {
    const path = agency ? company : personal;
    const initial = { ...profile, published: true, showRating: true };
    request.mockImplementation(async (route, method, data) => {
      if (route === 'v1/regions') return regions;
      if (route.startsWith('v1/account/professional-reviews/'))
        return {
          items: [],
          rating: 4,
          reviewCount: 2,
          writtenReviewCount: 1,
          page: 1,
          hasMore: false,
        };
      if (route === path && method === 'PATCH')
        return { ...initial, ...(data as object) };
      if (route === path) return { profile: initial };
      throw Error(route);
    });
    render(
      agency ? (
        <AgentPublicProfile agencyId="organization" expanded />
      ) : (
        <AgentPublicProfile expanded />
      ),
    );
    const setting = await screen.findByRole<HTMLInputElement>('checkbox', {
      name: 'Показывать общий рейтинг',
    });
    expect(setting.checked).toBe(true);
    expect(
      document.getElementById(setting.getAttribute('aria-describedby')!)
        ?.textContent,
    ).toContain('Текстовые отзывы');
    fireEvent.click(setting);
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
    await screen.findByText('Общий рейтинг скрыт на сайте.');
    expect(screen.getByText('4 из 5')).toBeTruthy();
    expect(screen.getByText('Оценки (2)')).toBeTruthy();
    expect(screen.getByText('Отзывы (1)')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Показывать общий рейтинг' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
    await waitFor(() =>
      expect(screen.queryByText('Общий рейтинг скрыт на сайте.')).toBeNull(),
    );
    const mutations = request.mock.calls.filter(
      ([, method]) => method === 'PATCH',
    );
    expect(
      mutations.map(([route, , data]) => [
        route,
        (data as { showRating: boolean }).showRating,
      ]),
    ).toEqual([
      [path, false],
      [path, true],
    ]);
    expect(screen.getByRole('link', { name: 'Как на сайте' })).toBeTruthy();
  },
);

test.each([false, true])(
  'saving and publication are distinct, and hiding preserves dirty metadata (agency=%s)',
  async (agency) => {
    const path = agency ? company : personal;
    const nameParts = {
      lastName: 'Соколова',
      firstName: 'Анна',
      middleName: 'Ильинична',
    };
    const name = agency ? 'Агентство РАУИ' : 'Соколова Анна Ильинична';
    let stored:
      | (typeof profile & { about?: string; nameParts?: typeof nameParts })
      | null = null;
    request.mockImplementation(async (route, method, data) => {
      if (route === 'v1/regions') return regions;
      if (route === path && method === 'PATCH') {
        const input = data as { about: string; published?: boolean };
        expect(input).not.toHaveProperty('published');
        stored = {
          ...profile,
          name,
          about: input.about,
          published: stored?.published ?? false,
          ...(agency ? {} : { nameParts }),
        };
        return stored;
      }
      if (route === path + '/publication' && method === 'PATCH') {
        const { published } = data as { published: boolean };
        if (!stored) throw Error('Profile must be saved first');
        stored = { ...stored, published };
        if (published) throw new ApiError('Lost response', 503);
        return stored;
      }
      if (route === path) return { profile: stored };
      if (route === 'v1/search/professionals/' + profile.id)
        return { id: profile.id, kind: 'agency', listingCount: 0 };
      throw Error(route);
    });
    show(agency);
    const publish = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Опубликовать',
    });
    expect(publish.disabled).toBe(true);
    if (agency) {
      expect(
        screen.queryByRole('spinbutton', { name: 'Стаж в недвижимости, лет' }),
      ).toBeNull();
      fireEvent.change(
        screen.getByRole('textbox', { name: 'Название агентства' }),
        {
          target: { value: name },
        },
      );
    } else {
      fireEvent.change(screen.getByRole('textbox', { name: /^Фамилия/ }), {
        target: { value: nameParts.lastName },
      });
      fireEvent.change(screen.getByRole('textbox', { name: 'Имя' }), {
        target: { value: nameParts.firstName },
      });
      fireEvent.change(
        screen.getByRole('textbox', { name: 'Отчество (при наличии)' }),
        {
          target: { value: nameParts.middleName },
        },
      );
    }
    fireEvent.click(screen.getByRole('checkbox', { name: 'Москва' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
    await screen.findByText('Профиль сохранён.');
    expect(publish.disabled).toBe(false);
    expect(screen.getByText('Профиль скрыт в каталоге')).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      path,
      'PATCH',
      expect.objectContaining(
        agency
          ? { name }
          : { nameParts: { ...nameParts, publicStyle: 'first' } },
      ),
    );
    fireEvent.click(publish);
    await screen.findByText('Профиль опубликован.');
    expect(screen.getByText('Профиль виден в каталоге')).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      path + '/publication',
      'PATCH',
      { published: true },
      { requireSession: true },
    );
    const draft = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: agency ? 'О компании' : 'О себе',
    });
    fireEvent.change(draft, { target: { value: 'Несохранённое описание' } });
    fireEvent.click(screen.getByRole('button', { name: 'Снять с публикации' }));
    await screen.findByText('Публикация снята.');
    expect(draft.value).toBe('Несохранённое описание');
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Опубликовать',
      }).disabled,
    ).toBe(true);
    expect(request).toHaveBeenLastCalledWith(
      path + '/publication',
      'PATCH',
      { published: false },
      { requireSession: true },
    );
  },
);

test('a legacy public name is kept when saving other fields of an existing visible profile', async () => {
  const legacy = {
    ...profile,
    name: 'Анна «Новое имя»',
    published: true,
    nameParts: null,
  };
  request.mockImplementation(async (route, method) => {
    if (route === 'v1/regions') return regions;
    if (route === personal)
      return method === 'PATCH' ? legacy : { profile: legacy };
    throw Error(route);
  });
  show();
  await screen.findByText('Сейчас в карточке — ' + legacy.name);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: /^Фамилия/ }).value,
  ).toBe('');
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Имя' }).value,
  ).toBe('');
  fireEvent.change(screen.getByRole('textbox', { name: 'О себе' }), {
    target: { value: 'Новое описание' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
  await screen.findByText('Профиль сохранён.');
  expect(screen.getByText('Профиль виден в каталоге')).toBeTruthy();
  const save = request.mock.calls.find(([, method]) => method === 'PATCH');
  expect(save?.[2]).toMatchObject({
    name: legacy.name,
    about: 'Новое описание',
  });
  expect(save?.[2]).not.toHaveProperty('published');
  expect(save?.[2]).not.toHaveProperty('nameParts');
});

test('ordinary agent profile saves a changed experience, clears it and preserves it when omitted', async () => {
  let stored: typeof profile & { experienceYears: number | null } = {
    ...profile,
    experienceYears: 7,
  };
  request.mockImplementation(async (route, method, data) => {
    if (route === 'v1/regions') return regions;
    if (route !== personal) throw Error(route);
    if (method !== 'PATCH') return { profile: stored };
    const input = data as { experienceYears?: number | null };
    stored = { ...stored, ...input };
    return stored;
  });
  show();
  const experience = await screen.findByRole<HTMLInputElement>('spinbutton', {
    name: 'Стаж в недвижимости, лет',
  });
  expect(experience.value).toBe('7');
  const save = screen.getByRole('button', { name: 'Сохранить профиль' });
  function patches() {
    return request.mock.calls.filter(([, method]) => method === 'PATCH');
  }
  fireEvent.click(save);
  await screen.findByText('Профиль сохранён.');
  expect(patches()[0]?.[2]).not.toHaveProperty('experienceYears');

  for (const [value, expected] of [
    ['0', 0],
    ['', null],
  ] as const) {
    const count = patches().length + 1;
    fireEvent.change(experience, { target: { value } });
    fireEvent.click(save);
    await screen.findByText('Профиль сохранён.');
    expect(patches()).toHaveLength(count);
    expect(patches().at(-1)?.[2]).toMatchObject({ experienceYears: expected });
  }

  fireEvent.change(experience, { target: { value: '81' } });
  fireEvent.submit(experience.form!);
  expect(
    screen.getByText('Укажите стаж целым числом от 0 до 80 лет.'),
  ).toBeTruthy();
  expect(document.activeElement).toBe(experience);
  expect(patches()).toHaveLength(3);
});

test('a change typed while saving remains unsaved and blocks publication', async () => {
  let confirm: (() => void) | undefined;
  request.mockImplementation(async (route, method) => {
    if (route === 'v1/regions') return regions;
    if (route === personal && method === 'PATCH')
      return new Promise((resolve) => {
        confirm = () => resolve({ ...profile, about: 'Отправленный текст' });
      });
    if (route === personal) return { profile };
    throw Error(route);
  });
  show();
  const about = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'О себе',
  });
  fireEvent.change(about, { target: { value: 'Отправленный текст' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
  expect(confirm).toBeTypeOf('function');
  fireEvent.change(about, {
    target: { value: 'Текст после начала сохранения' },
  });
  await act(async () => confirm?.());
  await screen.findByText('Профиль сохранён.');
  expect(about.value).toBe('Текст после начала сохранения');
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Опубликовать' })
      .disabled,
  ).toBe(true);
});

test('saves a new unpublished profile first, then adds, replaces and removes its private portrait', async () => {
  let created = false;
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (path === personal && method === 'PATCH') {
      created = true;
      return profile;
    }
    if (path === personal) return { profile: created ? profile : null };
    if (path === personal + '/image' && method === 'PUT')
      return {
        imageId:
          request.mock.calls.filter(([, verb]) => verb === 'PUT').length === 1
            ? 'first'
            : 'second',
      };
    if (path === personal + '/image/second' && method === 'DELETE')
      return { imageId: null };
    throw Error(path);
  });
  show();
  await screen.findByText('Сохраните профиль, чтобы добавить фото агента.');
  expect(screen.queryByLabelText(/^Выбрать (фото|логотип)$/)).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: /^Фамилия/ }), {
    target: { value: 'Соколова' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Имя' }), {
    target: { value: 'Анна' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
  const editor = await screen.findByRole('region', { name: 'Фото агента' });
  choose(png());
  await within(editor).findByRole('img', {
    name: 'Предпросмотр круглого аватара',
  });
  fireEvent.click(
    within(editor).getByRole('button', { name: 'Загрузить фото' }),
  );
  const first = await within(editor).findByRole('img', { name: 'Фото агента' });
  expect(imageSource(first)).toBe('/api/' + personal + '/image/first');
  expect(request).toHaveBeenCalledWith(personal + '/image', 'PUT', {
    filename: 'avatar.webp',
    mime: 'image/webp',
    base64: 'AQID',
    expectedImageId: null,
  });
  choose(png());
  await within(editor).findByRole('img', {
    name: 'Предпросмотр круглого аватара',
  });
  fireEvent.click(
    within(editor).getByRole('button', { name: 'Заменить фото' }),
  );
  await waitFor(() =>
    expect(imageSource(within(editor).getByRole('img'))).toBe(
      '/api/' + personal + '/image/second',
    ),
  );
  expect(request).toHaveBeenCalledWith(
    personal + '/image',
    'PUT',
    expect.objectContaining({ expectedImageId: 'first' }),
  );
  fireEvent.click(
    within(editor).getByRole('button', { name: 'Использовать инициалы' }),
  );
  await within(editor).findByText('Изображение удалено.');
  expect(within(editor).queryByRole('img')).toBeNull();
  expect(request).toHaveBeenCalledWith(personal + '/image/second', 'DELETE');
  expect(
    screen.queryByRole('link', { name: 'Открыть публичный профиль' }),
  ).toBeNull();
});

test('on an agency conflict shows the current logo and requires an explicit new selection, preserving unsaved metadata', async () => {
  let reads = 0;
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (path === company)
      return {
        profile: { ...profile, imageId: ++reads === 1 ? 'old' : 'changed' },
      };
    if (method === 'PUT') throw new ApiError('changed', 409);
    throw Error(path);
  });
  show(true);
  await screen.findByRole('region', { name: 'Логотип агентства' });
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Название агентства' }),
    {
      target: { value: 'Название в работе' },
    },
  );
  choose(png());
  fireEvent.click(screen.getByRole('button', { name: 'Заменить логотип' }));
  await screen.findByText(/Изображение уже изменилось/);
  await waitFor(() =>
    expect(imageSource(screen.getByRole('img'))).toBe(
      '/api/' + company + '/image/changed',
    ),
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Заменить логотип' })
      .disabled,
  ).toBe(true);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Название агентства',
    }).value,
  ).toBe('Название в работе');
  expect(request.mock.calls.filter(([, verb]) => verb === 'PUT')).toHaveLength(
    1,
  );
});

test('invalid file is rejected locally and loss of permissions removes the private preview and editing controls', async () => {
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (path === company) return { profile: { ...profile, imageId: 'logo' } };
    if (method === 'DELETE') throw new ApiError('denied', 403);
    throw Error(path);
  });
  show(true);
  await screen.findByRole('img', { name: 'Логотип агентства' });
  choose(new File(['svg'], 'logo.svg', { type: 'image/svg+xml' }));
  expect(screen.getByRole('alert').textContent).toContain('JPG, PNG или WebP');
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Заменить логотип' })
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Удалить логотип' }));
  await screen.findByText(/Доступ к изменению этого профиля закрыт/);
  expect(screen.queryByRole('img')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Сохранить профиль' }),
  ).toBeNull();
});

test('switching an organization during upload cannot place its logo on another profile', async () => {
  let complete: (data: { imageId: string }) => void = () => {
    throw Error('Not uploading');
  };
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (path.endsWith('/image') && method === 'PUT')
      return new Promise((resolve) => {
        complete = resolve;
      });
    return {
      profile: {
        ...profile,
        id: path.endsWith('/second') ? 'second' : 'first',
      },
    };
  });
  const view = show(true);
  await screen.findByLabelText(/^Выбрать (фото|логотип)$/);
  choose(png());
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить логотип' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      company + '/image',
      'PUT',
      expect.any(Object),
    ),
  );
  view.rerender(<AgentPublicProfile agencyId="second" />);
  fireEvent.click(screen.getByText('Публичный профиль агентства'));
  await screen.findByLabelText(/^Выбрать (фото|логотип)$/);
  await act(async () => {
    complete({ imageId: 'old-logo' });
  });
  expect(screen.queryByRole('img')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Загрузить логотип' }),
  ).toBeTruthy();
});

test('profile save persists a pending crop exactly once, blocks publication and restores the private image on reopen', async () => {
  let saved = { ...profile };
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (path === personal && method === 'PATCH') return saved;
    if (path === personal) return { profile: saved };
    if (path === personal + '/image' && method === 'PUT') {
      saved = { ...saved, imageId: 'private' };
      return { imageId: saved.imageId };
    }
    throw Error(path);
  });
  const view = show();
  await screen.findByText(/Добавьте своё фото/);
  const publish = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Опубликовать',
  });
  const save = screen.getByRole('button', { name: 'Сохранить профиль' });
  choose(png());
  await screen.findByText(/Фото выбрано/);
  expect(screen.queryByText(/Добавьте своё фото/)).toBeNull();
  expect(publish.disabled).toBe(true);
  fireEvent.click(save);
  fireEvent.click(save);
  await screen.findByText('Профиль сохранён.');
  expect(publish.disabled).toBe(false);
  expect(
    request.mock.calls
      .filter(([, method]) => method === 'PUT' || method === 'PATCH')
      .map(([, method]) => method),
  ).toEqual(['PATCH', 'PUT']);
  expect(imageSource(screen.getByRole('img', { name: 'Фото агента' }))).toBe(
    '/api/' + personal + '/image/private',
  );
  fireEvent.click(save);
  await screen.findByText('Профиль сохранён.');
  expect(
    request.mock.calls.filter(([, method]) => method === 'PUT'),
  ).toHaveLength(1);
  view.unmount();
  show();
  await screen.findByLabelText('Выбрать другое фото');
  expect(screen.queryByText(/Добавьте своё фото/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Загрузить фото' })).toBeNull();
  expect(imageSource(screen.getByRole('img', { name: 'Фото агента' }))).toBe(
    '/api/' + personal + '/image/private',
  );
});

test('after storage failure the crop remains editable, success waits for upload and the next save uses the original version', async () => {
  let fail = true;
  const current = { ...profile, imageId: 'old' };
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (path === personal)
      return method === 'PATCH' ? current : { profile: current };
    if (method === 'PUT') {
      if (fail) throw new ApiError('offline', 503);
      return { imageId: 'new' };
    }
    throw Error(path);
  });
  show();
  await screen.findByLabelText('Выбрать другое фото');
  choose(png());
  await screen.findByText(/Фото выбрано/);
  const save = screen.getByRole('button', { name: 'Сохранить профиль' });
  fireEvent.click(save);
  await screen.findByText(/Фото не сохранено/);
  expect(screen.queryByText('Профиль сохранён.')).toBeNull();
  expect(
    screen.getByRole('img', { name: 'Предпросмотр круглого аватара' }),
  ).toBeTruthy();
  fail = false;
  fireEvent.click(save);
  await screen.findByText('Фото сохранено.');
  expect(imageSource(screen.getByRole('img', { name: 'Фото агента' }))).toBe(
    '/api/' + personal + '/image/new',
  );
  expect(request).toHaveBeenLastCalledWith(
    personal + '/image',
    'PUT',
    expect.objectContaining({ expectedImageId: 'old' }),
  );
});

test.each(['Сохранить профиль', 'Снять с публикации'])(
  'a concurrent portrait reported by %s must not be overwritten by a stale crop',
  async (action) => {
    const saved = { ...profile, imageId: 'old', published: true };
    request.mockImplementation(async (path, method) => {
      if (path === 'v1/regions') return regions;
      if (method === 'PATCH')
        return { ...saved, imageId: 'newer', published: false };
      if (path === personal) return { profile: saved };
      throw Error(path);
    });
    show();
    await screen.findByLabelText('Выбрать другое фото');
    choose(png());
    await screen.findByText(/Фото выбрано/);
    fireEvent.click(screen.getByRole('button', { name: action }));
    await screen.findByText(/Фото в профиле изменилось/);
    expect(screen.queryByRole('button', { name: 'Заменить фото' })).toBeNull();
    expect(imageSource(screen.getByRole('img', { name: 'Фото агента' }))).toBe(
      '/api/' + personal + '/image/newer',
    );
    expect(
      request.mock.calls.filter(([, method]) => method === 'PUT'),
    ).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Отменить выбор' }));
    expect(screen.queryByText(/Фото в профиле изменилось/)).toBeNull();
  },
);

test('cancel an invalid selected portrait without deleting the saved photo or saving a broken file', async () => {
  request.mockImplementation(async (path) =>
    path === 'v1/regions'
      ? regions
      : { profile: { ...profile, imageId: 'old' } },
  );
  show();
  await screen.findByLabelText('Выбрать другое фото');
  choose(new File(['fake'], 'bad.svg', { type: 'image/svg+xml' }));
  const save = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Сохранить профиль',
  });
  await waitFor(() => expect(save.disabled).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'Отменить выбор' }));
  expect(save.disabled).toBe(false);
  expect(imageSource(screen.getByRole('img', { name: 'Фото агента' }))).toBe(
    '/api/' + personal + '/image/old',
  );
  expect(request.mock.calls.filter(([, method]) => method)).toHaveLength(0);
});

test('a lost upload response and unavailable refresh keep stale replacement disabled until the profile is fetched again', async () => {
  let reads = 0;
  request.mockImplementation(async (path, method) => {
    if (path === 'v1/regions') return regions;
    if (method === 'PUT') throw Error('lost response');
    if (path === personal) {
      reads++;
      if (reads === 2) throw Error('offline');
      return {
        profile: { ...profile, imageId: reads === 1 ? 'before' : 'after' },
      };
    }
    throw Error(path);
  });
  show();
  await screen.findByRole('img', { name: 'Фото агента' });
  choose(png());
  await screen.findByRole('img', { name: 'Предпросмотр круглого аватара' });
  fireEvent.click(screen.getByRole('button', { name: 'Заменить фото' }));
  const retry = await screen.findByRole('button', {
    name: 'Проверить текущее изображение',
  });
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Использовать инициалы',
    }).disabled,
  ).toBe(true);
  fireEvent.click(retry);
  await waitFor(() =>
    expect(imageSource(screen.getByRole('img'))).toBe(
      '/api/' + personal + '/image/after',
    ),
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', {
      name: 'Использовать инициалы',
    }).disabled,
  ).toBe(false);
  expect(request.mock.calls.filter(([, verb]) => verb === 'PUT')).toHaveLength(
    1,
  );
});

test('the agency requests its current catalog total on demand and can retry after a failed read', async () => {
  const summary = 'v1/search/professionals/' + profile.id;
  let attempts = 0;
  request.mockImplementation(async (path) => {
    if (path === company) return { profile: { ...profile, published: true } };
    if (path === 'v1/regions') return regions;
    if (path === summary) {
      attempts++;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return {
        id: profile.id,
        kind: 'agency',
        listingCount: 28,
        listingPageCount: 3,
        listingCountsByRegion: { moscow: 20 },
      };
    }
    throw Error(path);
  });
  show(true);
  const open = await screen.findByRole('button', {
    name: 'Показать число объявлений',
  });
  expect(attempts).toBe(0);
  fireEvent.click(open);
  expect((await screen.findByRole('alert')).textContent).toMatch(
    /число объявлений/,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку статистики' }),
  );
  await screen.findByText('Объявлений агентства в каталоге сейчас — 28.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(request.mock.calls.filter(([path]) => path === summary)).toEqual([
    [summary],
    [summary],
  ]);
});

test('an outstanding catalog total from the previous agency cannot appear under the selected agency', async () => {
  let finish!: (value: {
    id: string;
    kind: string;
    listingCount: number;
  }) => void;
  request.mockImplementation(async (path) => {
    if (path === company)
      return { profile: { ...profile, id: 'first-profile', published: true } };
    if (path === personal + '/agency/second')
      return { profile: { ...profile, id: 'second-profile', published: true } };
    if (path === 'v1/regions') return regions;
    if (path === 'v1/search/professionals/first-profile')
      return new Promise((resolve) => {
        finish = resolve;
      });
    if (path === 'v1/search/professionals/second-profile')
      return { id: 'second-profile', kind: 'agency', listingCount: 0 };
    throw Error(path);
  });
  const view = show(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Показать число объявлений' }),
  );
  await screen.findByText('Загружаем число объявлений…');
  view.rerender(<AgentPublicProfile agencyId="second" />);
  fireEvent.click(screen.getByText('Публичный профиль агентства'));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Показать число объявлений' }),
  );
  await screen.findByText('Объявлений агентства в каталоге сейчас — 0.');
  await act(async () =>
    finish({ id: 'first-profile', kind: 'agency', listingCount: 75 }),
  );
  expect(screen.queryByText(/— 75\./)).toBeNull();
  expect(
    screen.getByText('Объявлений агентства в каталоге сейчас — 0.'),
  ).toBeTruthy();
});

test.each([
  { agency: true, published: false },
  { agency: false, published: true },
])(
  'catalog statistics are hidden for agency=$agency published=$published',
  async ({ agency, published }) => {
    request.mockImplementation(async (path) => {
      if (path === 'v1/regions') return regions;
      if (path === (agency ? company : personal))
        return { profile: { ...profile, published } };
      throw Error(path);
    });
    show(agency);
    await screen.findByRole('button', { name: 'Сохранить профиль' });
    expect(
      screen.queryByRole('button', { name: 'Показать число объявлений' }),
    ).toBeNull();
  },
);

test('a response identifying a different profile does not disclose its total', async () => {
  request.mockImplementation(async (path) => {
    if (path === company) return { profile: { ...profile, published: true } };
    if (path === 'v1/regions') return regions;
    if (path === 'v1/search/professionals/' + profile.id)
      return { id: 'another-agency', kind: 'agency', listingCount: 21 };
    throw Error(path);
  });
  show(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Показать число объявлений' }),
  );
  await screen.findByRole('button', { name: 'Повторить загрузку статистики' });
  expect(screen.queryByText(/— 21\./)).toBeNull();
});

test.each([false, true])(
  'the profile editor restores and saves declared directory fields (agency=%s)',
  async (agency) => {
    const path = agency ? company : personal;
    const initial = {
      ...profile,
      services: ['rent'],
      specializations: ['secondary'],
      districts: [{ regionCode: 'moscow', name: 'Арбат' }],
      publicInn: agency ? '7707083893' : null,
    };
    request.mockImplementation(async (target, method, body) => {
      if (target === 'v1/regions') return regions;
      if (target === path && method === 'PATCH')
        return { ...initial, ...(body as object) };
      if (target === path) return { profile: initial };
      throw Error(target);
    });
    show(agency);
    const district = await screen.findByLabelText(/Районы работы — Москва/);
    expect((district as HTMLTextAreaElement).value).toBe('Арбат');
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Аренда' })
        .checked,
    ).toBe(true);
    fireEvent.click(screen.getByLabelText('Продажа'));
    fireEvent.click(screen.getByLabelText('Вторичное жильё'));
    fireEvent.click(screen.getByLabelText('Новостройки'));
    fireEvent.change(district, {
      target: { value: '  Арбат  \nХамовники\nАрбат' },
    });
    if (agency) {
      const inn = screen.getByRole('textbox', {
        name: /Публичный ИНН агентства/,
      });
      fireEvent.change(inn, { target: { value: '7707083894' } });
      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить профиль' }),
      );
      await screen.findByText(/Проверьте ИНН агентства/);
      expect(
        request.mock.calls.filter(([, method]) => method === 'PATCH'),
      ).toHaveLength(0);
      fireEvent.change(inn, { target: { value: '' } });
    } else
      expect(
        screen.queryByLabelText(/Публичный ИНН агентства|Сайт агентства/),
      ).toBeNull();
    fireEvent.change(screen.getByLabelText(agency ? 'О компании' : 'О себе'), {
      target: { value: 'Работаю в Москве.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
    await screen.findByText('Профиль сохранён.');
    expect(request).toHaveBeenCalledWith(path, 'PATCH', {
      about: 'Работаю в Москве.',
      allowChat: true,
      showRating: true,
      name: 'Анна',
      regionCodes: ['moscow'],
      services: ['sell', 'rent'],
      specializations: ['new_build'],
      districts: [
        { regionCode: 'moscow', name: 'Арбат' },
        { regionCode: 'moscow', name: 'Хамовники' },
      ],
      ...(agency ? { publicInn: null, websiteUrl: null } : {}),
    });
  },
);
