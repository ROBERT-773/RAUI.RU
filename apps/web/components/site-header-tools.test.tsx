import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { HeaderAccountLinks, SiteHeaderTools } from './site-header-tools';
import SiteFooter from './site-footer';
import SiteFrame from './site-frame';
import { catalogNavigation } from '../lib/catalog-links';

const { refresh, selectedSegment } = vi.hoisted(() => ({
  refresh: vi.fn(),
  selectedSegment: vi.fn<() => string | null>(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
  useSelectedLayoutSegment: selectedSegment,
  usePathname: () => '/account/listings/new',
  useSearchParams: () => new URLSearchParams(),
}));
const regions = [
  { code: 'moscow', name: 'Москва' },
  { code: 'kazan', name: 'Татарстан' },
];
beforeEach(() => {
  localStorage.clear();
  document.cookie = 'raui_search_region=; Path=/; Max-Age=0';
});
const dialogMethods = Object.getOwnPropertyDescriptors(
  HTMLDialogElement.prototype,
);
afterEach(() => {
  for (const name of ['showModal', 'close'] as const) {
    if (dialogMethods[name])
      Object.defineProperty(
        HTMLDialogElement.prototype,
        name,
        dialogMethods[name],
      );
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  refresh.mockClear();
});

test('guest links retain sign-in and publishing dialogs, and signed-in utilities link to the real account routes', () => {
  const { rerender } = render(
    <SiteHeaderTools signedIn={false} regions={regions} preferred="" />,
  );
  expect(
    screen
      .getByRole('link', { name: 'Вход и регистрация' })
      .getAttribute('aria-haspopup'),
  ).toBe('dialog');
  expect(
    screen
      .getByRole('link', { name: 'Разместить объявление' })
      .getAttribute('aria-haspopup'),
  ).toBe('dialog');
  rerender(<SiteHeaderTools signedIn regions={regions} preferred="" />);
  expect(screen.queryByRole('link', { name: 'Вход и регистрация' })).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Сообщения' }).getAttribute('href'),
  ).toBe('/account?tab=messages');
  expect(
    screen
      .getByRole('link', { name: 'Избранное' })
      .getAttribute('aria-haspopup'),
  ).toBeNull();
  fireEvent.click(screen.getByText('Личный кабинет'));
  expect(
    screen
      .getByRole('link', { name: 'Профиль и контакты' })
      .getAttribute('href'),
  ).toBe('/account?section=contacts');
  fireEvent.keyDown(screen.getByText('Личный кабинет'), { key: 'Escape' });
  expect(screen.getByText('Личный кабинет').closest('details')?.open).toBe(
    false,
  );
  window.dispatchEvent(new Event('raui-session-changed'));
  expect(refresh).toHaveBeenCalledOnce();
});

test('region selection and search use the public catalog, remember the selection and focus the requested field', () => {
  const { container } = render(
    <SiteHeaderTools signedIn={false} regions={regions} preferred="moscow" />,
  );
  const nativeDialog = container.querySelector('dialog')!;
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ cities: {} }) }),
  );
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Выбрать регион: Москва' }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Выбрать регион' });
  expect(within(dialog).queryByRole('combobox')).toBeNull();
  expect(within(dialog).getByRole('searchbox')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Татарстан' }));
  expect(document.cookie).not.toContain('raui_search_region=kazan');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));
  expect(document.cookie).toContain('raui_search_region=kazan');
  expect(refresh).toHaveBeenCalled();
  expect(localStorage.getItem('raui-search-region')).toBe('kazan');
  expect(
    screen.getByRole('button', { name: 'Выбрать регион: Татарстан' }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Поиск недвижимости' }));
  const region = within(nativeDialog).getByRole('combobox', { name: 'Регион' });
  const query = within(nativeDialog).getByRole('searchbox', {
    name: 'Что ищете?',
  });
  expect(document.activeElement).toBe(query);
  fireEvent.change(query, { target: { value: 'парк' } });
  expect(Object.fromEntries(new FormData(query.closest('form')!))).toEqual({
    region: 'kazan',
    q: 'парк',
  });
  fireEvent.change(region, { target: { value: '' } });
  fireEvent.submit(query.closest('form')!);
  expect(document.cookie).toContain('raui_search_region=all');
  expect(
    screen.getByRole('button', { name: 'Выбрать регион: Вся Россия' }),
  ).toBeTruthy();
});

test('the signed-in publish action offers the draft list and a new listing', () => {
  const { container } = render(
    <SiteHeaderTools signedIn regions={regions} preferred="" />,
  );
  for (const dialog of container.querySelectorAll('dialog')) {
    dialog.showModal = () => {
      dialog.open = true;
    };
    dialog.close = () => {
      dialog.open = false;
    };
  }
  fireEvent.click(
    screen.getByRole('button', { name: 'Разместить объявление' }),
  );
  const choice = screen.getByRole('dialog', { name: 'Разместить объявление' });
  expect(
    within(choice)
      .getByRole('link', { name: 'Продолжить черновик' })
      .getAttribute('href'),
  ).toBe('/account/listings?status=draft');
  expect(
    within(choice)
      .getByRole('link', { name: 'Создать объявление' })
      .getAttribute('href'),
  ).toBe('/account/listings/new');
});

test('listing creation has a Sapphire home link and workspace breadcrumbs, with public navigation restored on exit', () => {
  const frame = () => (
    <SiteFrame header={<header>Каталог</header>} footer={<SiteFooter />}>
      <main>Раздел</main>
    </SiteFrame>
  );
  selectedSegment.mockReturnValue('account');
  const { rerender } = render(frame());
  expect(screen.queryByRole('banner')).toBeNull();
  expect(screen.queryByRole('contentinfo')).toBeNull();
  expect(
    screen
      .getByRole('img', { name: 'РАУИ' })
      .closest('a')
      ?.getAttribute('href'),
  ).toBe('/');
  expect(
    screen.queryByRole('navigation', { name: 'Нижняя навигация' }),
  ).toBeNull();
  expect(
    screen.getByRole('link', { name: 'На главную' }).getAttribute('href'),
  ).toBe('/#page-top');
  const crumbs = screen.getByRole('navigation', { name: 'Хлебные крошки' });
  expect(
    within(crumbs)
      .getByRole('link', { name: 'Мои объявления' })
      .getAttribute('href'),
  ).toBe('/account/listings');
  expect(crumbs.querySelector('[aria-current="page"]')?.textContent).toBe(
    'Новое объявление',
  );
  expect(screen.getByRole('main').textContent).toBe('Раздел');
  for (const segment of [null, 'search', 'professionals']) {
    selectedSegment.mockReturnValue(segment);
    rerender(frame());
    expect(screen.getByRole('banner')).toBeTruthy();
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).queryByRole('img')).toBeNull();
    expect(within(footer).queryByText('RAUI.RU')).toBeNull();
    expect(within(footer).getAllByRole('navigation')).toHaveLength(3);
    expect(screen.queryByRole('link', { name: 'На главную' })).toBeNull();
    const tabs = within(
      screen.getByRole('navigation', { name: 'Нижняя навигация' }),
    );
    expect(tabs.getAllByRole('link')).toHaveLength(4);
    expect(
      tabs.getByRole('link', { name: 'Избранное' }).getAttribute('href'),
    ).toBe('/account?tab=favorite');
    expect(
      tabs.getByRole('link', { name: 'Профиль' }).getAttribute('href'),
    ).toBe('/account');
    expect(
      tabs.getByRole('link', { name: 'Главная' }).getAttribute('aria-current'),
    ).toBe(segment === null ? 'page' : null);
    expect(
      tabs.getByRole('link', { name: 'Поиск' }).getAttribute('aria-current'),
    ).toBe(segment === 'search' ? 'page' : null);
  }

  selectedSegment.mockReturnValue('admin');
  rerender(frame());
  expect(
    screen.queryByRole('navigation', { name: 'Нижняя навигация' }),
  ).toBeNull();
});

test('the public mobile menu keeps its gated account links', () => {
  render(<HeaderAccountLinks signedIn={false} />);
  expect(
    screen
      .getByRole('link', { name: 'Уведомления' })
      .getAttribute('aria-haspopup'),
  ).toBe('dialog');
});

test('footer groups existing catalog, editorial and support routes', () => {
  render(<SiteFooter />);
  const footer = screen.getByRole('contentinfo');
  expect(within(footer).getAllByRole('navigation')).toHaveLength(3);
  for (const [name, href] of [
    ['Агенты и агентства', '/professionals'],
    ['Новости недвижимости', '/news'],
    ['Сервисы', '/services'],
    ['Мобильная версия сайта', '/services#mobile'],
    ['Документы для сделки', '/articles/sdelka'],
    ['Статус обращения', '/support/status'],
    ['Правила размещения', '/support/placement-rules'],
  ] as const) {
    expect(
      within(footer).getByRole('link', { name }).getAttribute('href'),
    ).toBe(href);
    expect(footer.querySelectorAll(`a[href="${href}"]`)).toHaveLength(1);
  }
});

test('desktop and compact navigation keep seven property sections and guides', () => {
  expect(catalogNavigation.map(({ label }) => label)).toEqual([
    'Аренда',
    'Посуточно',
    'Продажа',
    'Новостройки',
    'Дома',
    'Участки',
    'Коммерческая',
    'Полезное',
  ]);
  expect(
    catalogNavigation.find(({ href }) => href === '/articles')?.label,
  ).toBe('Полезное');
});
