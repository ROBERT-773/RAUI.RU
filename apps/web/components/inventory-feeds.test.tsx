import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import Page from '../app/account/listings/page';
import { api } from '../lib/client';

vi.mock('../lib/server', () => ({ publicRegions: async () => [] }));
vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const id = '16990543-97cf-4705-9c29-253c200ad3b7',
  revision = '5467134b-dad9-4015-92c8-cfe457260155';
const draftsPath = 'v1/account/feeds/drafts';
const draft = {
  provider: 'cian',
  name: 'Мои квартиры',
  host: 'feeds.example',
  revision,
};
async function visit(
  role: string,
  verified: boolean,
  drafts: object[] = [],
  tab = 'feed',
  companies = true,
) {
  const org = (id: string, name: string, access: string) => ({
    id,
    name,
    kind: role,
    active: true,
    membership_role: access,
    membership_active: true,
  });
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (path === 'v1/auth/me')
      return {
        id,
        role,
        email_verified_at: 'now',
        phone_verified_at: verified ? 'now' : null,
        registration_approval_state: 'approved',
      };
    if (path === draftsPath) return method === 'PUT' ? draft : drafts;
    if (path === 'v1/organizations')
      return companies
        ? [
            org('first', 'Первая', 'owner'),
            org('second', 'Вторая', 'admin'),
            org('third', 'Чужая', 'member'),
          ]
        : [];
    if (path.endsWith('/link'))
      return { feed: { id: 'feed' }, preview: { runId: 'run' } };
    if (path === 'v1/listings/summary')
      return {
        active: 0,
        archived: 0,
        drafts: 0,
        removed: 0,
        total: 0,
        rent: 0,
        sale: 0,
      };
    if (path.includes('listing-drafts/page')) return { items: [], next: null };
    return [];
  });
  render(
    await Page({ searchParams: Promise.resolve({ agency: 'first', tab }) }),
  );
}
test('a confirmed-email agency can save its HTTPS draft in Listings before phone verification or company creation', async () => {
  await visit('agency', false);
  expect(
    (await screen.findByRole('link', { name: 'Фид' })).getAttribute(
      'aria-current',
    ),
  ).toBe('page');
  expect(
    screen.getByRole('link', { name: 'Объявления' }).getAttribute('href'),
  ).toBe('/account/listings?agency=first');
  expect(
    screen
      .getByRole('link', { name: 'Как подключить фид' })
      .getAttribute('href'),
  ).toBe('/support/xml');
  fireEvent.click(screen.getByRole('button', { name: 'Добавить фид' }));
  const form = screen.getByRole('form', { name: 'Новый фид' });
  fireEvent.change(within(form).getByLabelText('Формат выгрузки'), {
    target: { value: 'cian' },
  });
  fireEvent.change(within(form).getByLabelText('Ссылка на фид'), {
    target: { value: 'https://feeds.example/list.xml?token=fixture' },
  });
  fireEvent.change(within(form).getByLabelText(/Название фида/), {
    target: { value: 'Мои квартиры' },
  });
  fireEvent.click(
    within(form).getByRole('button', { name: 'Сохранить черновик' }),
  );
  await screen.findByText('Черновик сохранён в вашем аккаунте.');
  expect(api).toHaveBeenCalledWith(
    draftsPath,
    'PUT',
    {
      ownerId: id,
      provider: 'cian',
      url: 'https://feeds.example/list.xml?token=fixture',
      name: 'Мои квартиры',
    },
    { requireSession: true },
  );
  expect(document.body.textContent).not.toContain('token=');
  expect(
    vi
      .mocked(api)
      .mock.calls.some(
        ([p]) =>
          p.endsWith('/link') ||
          p.endsWith('/links') ||
          p === 'v1/organizations',
      ),
  ).toBe(false);
});
test.each(['agency', 'developer'])(
  'verified %s selects one of its own managed companies before checking a saved draft',
  async (role) => {
    await visit(role, true, [draft]);
    const company = await screen.findByLabelText('Компания');
    expect((company as HTMLSelectElement).value).toBe('');
    expect(screen.queryByRole('option', { name: 'Чужая' })).toBeNull();
    fireEvent.change(company, { target: { value: 'first' } });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Открыть черновик' }),
    );
    const field = screen.getByLabelText('Ссылка на фид');
    fireEvent.change(field, {
      target: { value: 'https://feeds.example/wrong' },
    });
    fireEvent.change(screen.getByLabelText('Компания'), {
      target: { value: 'second' },
    });
    expect(
      (screen.getByLabelText('Ссылка на фид') as HTMLInputElement).value,
    ).toBe('');
    expect(screen.getByRole('form', { name: 'Новый фид' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть черновик' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Отправить на проверку' }),
    );
    await screen.findByText('Фид отправлен на предварительную проверку.');
    expect(api).toHaveBeenCalledWith(
      'v1/organizations/second/feeds/link',
      'POST',
      { provider: 'cian', name: 'Мои квартиры', draftRevision: revision },
      { idempotencyKey: expect.any(String), requireSession: true },
    );
    expect(
      vi
        .mocked(api)
        .mock.calls.some(
          ([p]) =>
            p === 'v1/account/feeds/link' ||
            p === 'v1/organizations/first/feeds/link',
        ),
    ).toBe(false);
  },
);
test('verified agency without a company saves drafts and the personal agent uses only its personal endpoint', async () => {
  await visit('agency', true, [], 'feed', false);
  await screen.findByText(/Для проверки нужна компания/);
  fireEvent.click(screen.getByRole('button', { name: 'Добавить фид' }));
  expect(
    screen.getByRole('button', { name: 'Сохранить черновик' }),
  ).toBeTruthy();
  cleanup();
  await visit('agent', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Добавить фид' }));
  fireEvent.change(screen.getByLabelText('Ссылка на фид'), {
    target: { value: 'https://feeds.example/new.xml' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Отправить на проверку' }),
  );
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      'v1/account/feeds/link',
      'POST',
      { provider: 'yandex', url: 'https://feeds.example/new.xml' },
      { idempotencyKey: expect.any(String), requireSession: true },
    ),
  );
});
test('the ordinary listings page links to the feed and keeps the selected agency', async () => {
  await visit('agency', false, [], '');
  const feed = await screen.findByRole('link', { name: 'Фид' });
  expect(feed.getAttribute('href')).toBe(
    '/account/listings?agency=first&tab=feed',
  );
  expect(
    screen
      .getByRole('link', { name: 'Объявления' })
      .getAttribute('aria-current'),
  ).toBe('page');
});
