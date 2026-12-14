import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import OwnerListings from './owner-listings';
import { api, ApiError } from '../lib/client';
import { saveLocalListingDraft } from '../lib/local-listing-draft';
import type { ListingForm } from './listing-form-drafts';
vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  localStorage.clear();
  vi.resetAllMocks();
});
test.each([false, true])(
  'creation keeps the saved draft in its dedicated editor, first read fails: %s',
  async (failFirstRead) => {
    let finish!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const newListing = {
      id: '11111111-1111-4111-8111-111111111111',
      version: 1,
      status: 'draft',
      deal_type: 'sale',
      title: '',
      price: null,
      description: '',
      property_id: 'apartment-property',
    };
    let draftReads = 0;
    let formVersion = 0;
    vi.mocked(api).mockImplementation(async (path, method, body) => {
      if (path === 'v1/auth/me')
        return {
          role: 'owner',
          email_verified_at: 'now',
          phone_verified_at: 'now',
        };
      if (path === `v1/listings/${newListing.id}`) {
        if (++draftReads === 1 && failFirstRead) throw new Error('Read failed');
        return newListing;
      }
      if (path === `v1/properties/${newListing.property_id}`)
        return { category_code: 'apartment', attributes: { area: 40 } };
      if (path.startsWith('v1/media/listing/') || path.endsWith('/history'))
        return [];
      if (path === 'v1/categories')
        return [{ code: 'apartment', name: 'Квартира' }];
      if (path.endsWith('/attributes'))
        return [
          { code: 'area', name: 'Площадь', kind: 'number', required: true },
        ];
      if (path.startsWith('v1/account/listing-drafts/page?'))
        return { items: [], next: null };
      if (path.startsWith('v1/account/listing-drafts/') && method === 'PUT') {
        const { version, form } = body as { version: number; form: unknown };
        expect(version).toBe(formVersion);
        return { id: path.split('/').at(-1), version: ++formVersion, form };
      }
      if (path === 'v1/listings' && method === 'POST') return pending;
      throw new Error(path);
    });
    window.history.replaceState(null, '', '/account/listings/new');
    render(<OwnerListings creationOnly />);
    await screen.findByRole('group', { name: 'Что хотите сделать?' });
    expect(screen.getByText('Шаг 1 из 8')).toBeTruthy();
    expect(
      within(
        screen.getByRole('navigation', { name: 'Шаги подачи' }),
      ).getAllByRole('listitem'),
    ).toHaveLength(8);
    expect(document.activeElement?.textContent).toBe('Что хотите сделать?');
    expect(screen.queryByRole('table')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Мои объявления' }).getAttribute('href'),
    ).toBe('/account/listings');
    fireEvent.click(await screen.findByRole('button', { name: 'Продать' }));
    expect(document.activeElement?.textContent).toBe('Тип недвижимости');
    expect(screen.getByText('Шаг 2 из 8')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Квартира' }));
    await screen.findByText('Шаг 2 из 8');
    const next = async (group: string) => {
      fireEvent.click(
        screen.getByRole('button', {
          name: /^(Указать адрес|К характеристикам)$/,
        }),
      );
      await screen.findByRole('group', { name: group });
    };
    await vi.waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Указать адрес',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    await next('Расположение');
    expect(screen.getByText('Шаг 3 из 8')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Адрес'), {
      target: { value: 'Москва, дом 1' },
    });
    const manualAddressDetails = screen
      .getByText('Уточнить адрес вручную')
      .closest('details');
    expect(manualAddressDetails?.open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'К характеристикам' }));
    expect(manualAddressDetails?.open).toBe(true);
    for (const [name, value] of [
      ['Регион', 'moscow'],
      ['Населённый пункт', 'Москва'],
      ['Долгота', '37.6'],
      ['Широта', '55.7'],
    ] as const)
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    await next('Характеристики объекта');
    expect(screen.getByText('Шаг 4 из 8')).toBeTruthy();
    const creation = screen
      .getByRole('heading', { name: 'Параметры квартиры', level: 1 })
      .closest('form')!;
    fireEvent.change(within(creation).getByLabelText('Площадь *'), {
      target: { value: '40' },
    });
    await vi.waitFor(() =>
      expect(
        (
          within(creation).getByRole('button', {
            name: 'Перейти к фотографиям',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(
      within(creation).getByRole('button', { name: 'Перейти к фотографиям' }),
    );
    await vi.waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        'v1/listings',
        'POST',
        expect.any(Object),
        expect.any(Object),
      ),
    );
    finish({ id: newListing.id });
    if (failFirstRead) {
      const retry = await screen.findByRole<HTMLButtonElement>('button', {
        name: 'Открыть сохранённый черновик',
      });
      await waitFor(() => expect(retry.disabled).toBe(false));
      fireEvent.click(retry);
    }
    const heading = await screen.findByRole('heading', {
      name: 'Фото и видео',
      level: 1,
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByText('Шаг 5 из 8')).toBeTruthy();
    expect(window.location.search).toBe(`?listing=${newListing.id}`);
    expect(screen.queryByRole('table')).toBeNull();
    expect(
      vi
        .mocked(api)
        .mock.calls.some(([path]) => path.startsWith('v1/listings?')),
    ).toBe(false);
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(
          ([path, method]) => path === 'v1/listings' && method === 'POST',
        ),
    ).toHaveLength(1);
    fireEvent.click(
      screen.getByRole('button', { name: 'Создать ещё объявление' }),
    );
    await screen.findByRole('group', { name: 'Что хотите сделать?' });
    expect(screen.getByText('Шаг 1 из 8')).toBeTruthy();
    expect(window.location.search).toBe('');
  },
  15_000,
);

const partialDraftId = 'c43c5ee9-0a85-420d-a371-c21195174efc';
const partialForm: ListingForm = {
  step: 1,
  deal: 'sale',
  category: 'apartment',
  region: 'moscow',
  organizationId: '',
  locality: 'Москва',
  address: 'Москва, Тестовая улица, 9',
  longitude: '',
  latitude: '',
  attributes: {},
  title: 'Черновик с адресом',
  price: '',
  terms: {},
};

test.each(['server', 'browser', 'reload'] as const)(
  '%s draft continues on the separate creation page',
  async (source) => {
    const userId = 'owner-on-creation-page';
    const record = { id: partialDraftId, form: partialForm, version: 1 };
    if (source !== 'server')
      expect(
        saveLocalListingDraft(userId, {
          ...record,
          version: 0,
          updatedAt: Date.now(),
        }),
      ).toBe(true);
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === 'v1/auth/me')
        return {
          id: userId,
          role: 'owner',
          email_verified_at: 'now',
          phone_verified_at: 'now',
        };
      if (path === 'v1/listings?limit=20') return [];
      if (path === 'v1/categories')
        return [{ code: 'apartment', name: 'Квартира' }];
      if (path.endsWith('/attributes')) return [];
      if (path === `v1/account/listing-drafts/${partialDraftId}`) return record;
      if (path.startsWith('v1/account/listing-drafts/page?'))
        return { items: source === 'server' ? [record] : [], next: null };
      if (path === 'v1/account/publication-quota') return { applies: false };
      throw new Error(path);
    });
    const table = render(<OwnerListings />);
    const continueLink = await screen.findByRole('link', {
      name: 'Продолжить: Черновик с адресом',
    });
    expect(continueLink.getAttribute('href')).toBe(
      `/account/listings/new?draft=${partialDraftId}`,
    );
    expect(
      screen.queryByRole('group', { name: 'Что хотите сделать?' }),
    ).toBeNull();
    table.unmount();

    render(
      <OwnerListings
        creationOnly
        initialDraftId={source === 'reload' ? '' : partialDraftId}
      />,
    );
    await screen.findByRole('group', { name: 'Расположение' });
    expect(screen.getByLabelText<HTMLInputElement>('Адрес').value).toBe(
      partialForm.address,
    );
    expect(screen.queryByRole('table')).toBeNull();
    const draftReads = vi
      .mocked(api)
      .mock.calls.filter(
        ([path, method]) =>
          path === `v1/account/listing-drafts/${partialDraftId}` &&
          (!method || method === 'GET'),
      );
    expect(draftReads).toHaveLength(source === 'server' ? 1 : 0);
  },
);

test('a guest cannot open a draft directly by its id', async () => {
  vi.mocked(api).mockRejectedValue(new ApiError('Войдите в аккаунт', 401));
  render(<OwnerListings creationOnly initialDraftId={partialDraftId} />);
  expect(
    (
      await screen.findByRole('link', { name: 'Войти или зарегистрироваться' })
    ).getAttribute('href'),
  ).toBe('/account?action=publish');
  expect(
    screen.queryByRole('group', { name: 'Что хотите сделать?' }),
  ).toBeNull();
  expect(vi.mocked(api).mock.calls.map(([path]) => path)).toEqual([
    'v1/auth/me',
  ]);
});
