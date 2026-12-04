import { afterEach, expect, test, vi } from 'vitest';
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
const png = () =>
  new File([new Uint8Array([1, 2, 3])], 'портрет.png', { type: 'image/png' });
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
  fireEvent.change(screen.getByLabelText('Файл изображения'), {
    target: { files: [file] },
  });
afterEach(() => {
  cleanup();
  request.mockReset();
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
  expect(screen.queryByLabelText('Файл изображения')).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Публичное имя' }), {
    target: { value: 'Анна' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить профиль' }));
  const editor = await screen.findByRole('region', { name: 'Фото агента' });
  choose(png());
  fireEvent.click(
    within(editor).getByRole('button', { name: 'Загрузить фото' }),
  );
  const first = await within(editor).findByRole('img', { name: 'Фото агента' });
  expect(first.getAttribute('src')).toBe('/api/' + personal + '/image/first');
  expect(request).toHaveBeenCalledWith(personal + '/image', 'PUT', {
    filename: 'портрет.png',
    mime: 'image/png',
    base64: 'AQID',
    expectedImageId: null,
  });
  choose(png());
  fireEvent.click(
    within(editor).getByRole('button', { name: 'Заменить фото' }),
  );
  await waitFor(() =>
    expect(within(editor).getByRole('img').getAttribute('src')).toBe(
      '/api/' + personal + '/image/second',
    ),
  );
  expect(request).toHaveBeenCalledWith(
    personal + '/image',
    'PUT',
    expect.objectContaining({ expectedImageId: 'first' }),
  );
  fireEvent.click(within(editor).getByRole('button', { name: 'Удалить фото' }));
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
  fireEvent.change(screen.getByRole('textbox', { name: 'Публичное имя' }), {
    target: { value: 'Название в работе' },
  });
  choose(png());
  fireEvent.click(screen.getByRole('button', { name: 'Заменить логотип' }));
  await screen.findByText(/Изображение уже изменилось/);
  await waitFor(() =>
    expect(screen.getByRole('img').getAttribute('src')).toBe(
      '/api/' + company + '/image/changed',
    ),
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Заменить логотип' })
      .disabled,
  ).toBe(true);
  expect(
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Публичное имя' })
      .value,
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
  await screen.findByLabelText('Файл изображения');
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
  await screen.findByLabelText('Файл изображения');
  await act(async () => {
    complete({ imageId: 'old-logo' });
  });
  expect(screen.queryByRole('img')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Загрузить логотип' }),
  ).toBeTruthy();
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
  fireEvent.click(screen.getByRole('button', { name: 'Заменить фото' }));
  const retry = await screen.findByRole('button', {
    name: 'Проверить текущее изображение',
  });
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Удалить фото' })
      .disabled,
  ).toBe(true);
  fireEvent.click(retry);
  await waitFor(() =>
    expect(screen.getByRole('img').getAttribute('src')).toBe(
      '/api/' + personal + '/image/after',
    ),
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Удалить фото' })
      .disabled,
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
      published: false,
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
