import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { listingCreationPath } from '../lib/publish-intent';
import PartnerDesk from './partner-desk';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn().mockResolvedValue({ items: [] }),
}));

function preventLinkNavigation(event: Event) {
  if (event.target instanceof Element && event.target.closest('a')) {
    event.preventDefault();
  }
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: media === '(max-width: 760px)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
  // Cancel the browser navigation after the React click handlers run.
  document.addEventListener('click', preventLinkNavigation);
});

afterEach(() => {
  cleanup();
  document.removeEventListener('click', preventLinkNavigation);
  vi.unstubAllGlobals();
});

function mobileNavigation() {
  return screen.getByRole('navigation', { name: 'Быстрая навигация кабинета' });
}

function mobileLabels() {
  return Array.from(mobileNavigation().querySelectorAll('a,button'), (item) =>
    item.textContent?.trim(),
  );
}

function mobileMenuButton() {
  return within(mobileNavigation()).getByRole('button', { name: 'Ещё' });
}

function mobileMenu() {
  return screen.getByRole('dialog', { name: 'Разделы кабинета' });
}

const partnerRoles = ['agent', 'agency'] as const;

test.each(partnerRoles)(
  'mobile %s has a direct posting action between listings and clients',
  (role) => {
    render(
      <PartnerDesk
        name="РАУИ"
        page="listings"
        heading="Мои объявления"
        role={role}
      >
        <p>Объявления</p>
      </PartnerDesk>,
    );
    expect(mobileLabels()).toEqual([
      'Главная',
      'Объекты',
      'Разместить',
      'Клиенты',
      'Ещё',
    ]);
    const nav = within(mobileNavigation());
    expect(
      nav.getAllByRole('link').map((item) => item.getAttribute('href')),
    ).toEqual([
      '/account',
      '/account/listings',
      listingCreationPath,
      '/account?section=clients',
    ]);
    expect(
      nav.getByRole('link', { name: 'Разместить объявление' }).textContent,
    ).toBe('Разместить');
    expect(nav.getByRole('link', { current: 'page' }).textContent).toBe(
      'Объекты',
    );
    expect(mobileMenuButton().hasAttribute('aria-current')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

test.each(partnerRoles)(
  'mobile %s highlights More for the wallet and keeps the full authorized directory',
  async (role) => {
    const user = userEvent.setup();
    render(
      <PartnerDesk name="РАУИ" page="wallet" heading="Кошелёк" role={role}>
        <p>Баланс</p>
      </PartnerDesk>,
    );
    const more = mobileMenuButton();
    expect(more.getAttribute('aria-current')).toBe('page');
    expect(
      within(mobileNavigation()).queryByRole('link', { current: 'page' }),
    ).toBeNull();
    await user.click(more);
    const menu = within(mobileMenu());
    const wallet = menu.getByRole('link', { name: 'Кошелёк', current: 'page' });
    const links = menu.getAllByRole('link');
    expect(links[0]).toBe(wallet);
    expect(wallet.getAttribute('href')).toBe('/account?section=wallet');
    const hrefs = links.map((item) => item.getAttribute('href'));
    for (const href of [
      '/account',
      '/account/listings',
      '/account?section=clients',
      '/account?section=analytics',
      '/account?section=contacts',
      '/account?tab=favorite',
      ...(role === 'agent'
        ? [
            '/account?section=organizations',
            '/account?section=feeds',
            '/account?section=card',
          ]
        : [
            '/account?section=company',
            '/account?section=team',
            '/account/listings?tab=feed',
          ]),
    ]) {
      expect(hrefs).toContain(href);
    }
    expect(hrefs).not.toContain(listingCreationPath);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(menu.getByRole('button', { name: 'Поиск по региону' })).toBeTruthy();
    expect(menu.getByRole('button', { name: 'Чат' })).toBeTruthy();
    await user.click(wallet);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(more.getAttribute('aria-current')).toBe('page');
  },
);

test('buyer distinguishes the direct catalog link and region search by their visible and accessible names', async () => {
  const user = userEvent.setup();
  render(
    <PartnerDesk name="РАУИ" page="home" heading="Кабинет" role="buyer">
      <p>Покупатель</p>
    </PartnerDesk>,
  );
  await user.click(mobileMenuButton());
  const menu = within(mobileMenu());
  const catalog = menu.getByRole('link', {
    name: 'Открыть каталог недвижимости',
  });
  const regional = menu.getByRole('button', { name: 'Поиск по региону' });
  expect(catalog.textContent?.trim()).toBe('Открыть каталог');
  expect(catalog.getAttribute('href')).toBe('/search');
  expect(regional.textContent?.trim()).toBe('Поиск по региону');
  await user.click(regional);
  const search = within(
    await screen.findByRole('dialog', { name: 'Поиск по региону' }),
  );
  expect(
    search.getByRole('combobox', { name: 'Регион' }).getAttribute('name'),
  ).toBe('region');
  expect(
    search.getByRole('searchbox', { name: 'Что ищете?' }).getAttribute('name'),
  ).toBe('q');
  expect(
    search
      .getByRole('button', { name: 'Найти недвижимость' })
      .closest('form')
      ?.getAttribute('action'),
  ).toBe('/search');
});

test.each(
  partnerRoles.flatMap(
    (role) =>
      [
        { role, access: 'approved', canPost: false },
        { role, access: 'pending', canPost: true },
        { role, access: 'rejected', canPost: true },
      ] as const,
  ),
)(
  'mobile $role keeps posting and wallet permissions with $access access, canPost=$canPost',
  async ({ role, access, canPost }) => {
    const user = userEvent.setup();
    render(
      <PartnerDesk
        name="РАУИ"
        page="home"
        heading="Кабинет"
        role={role}
        access={access}
        canPost={canPost}
      >
        <p>Главная</p>
      </PartnerDesk>,
    );
    const expected = ['Главная'];
    if (access !== 'rejected') expected.push('Объекты');
    if (access === 'approved') expected.push('Клиенты');
    expect(mobileLabels()).toEqual([...expected, 'Ещё']);
    await user.click(mobileMenuButton());
    const menu = within(mobileMenu());
    const hrefs = menu
      .getAllByRole('link')
      .map((item) => item.getAttribute('href'));
    expect(hrefs).not.toContain(listingCreationPath);
    expect(hrefs.includes('/account?section=wallet')).toBe(
      access === 'approved',
    );
    if (access !== 'approved')
      expect(hrefs).not.toContain('/account?section=clients');
    if (access === 'rejected') {
      expect(hrefs).not.toContain('/account/listings');
      expect(hrefs).not.toContain('/account?action=publish');
    } else {
      expect(
        menu
          .getByRole('link', { name: 'Подготовиться к размещению' })
          .getAttribute('href'),
      ).toBe('/account?action=publish');
    }
  },
);

test.each([
  { role: 'buyer', tabs: ['Главная', 'Поиск', 'Избранное', 'Ещё'] },
  { role: 'owner', tabs: ['Главная', 'Объекты', 'Аналитика', 'Ещё'] },
  {
    role: 'developer',
    tabs: ['Главная', 'Проекты', 'Объекты', 'Компания', 'Ещё'],
  },
] as const)(
  'mobile $role keeps role-specific navigation and publication access',
  async ({ role, tabs }) => {
    const user = userEvent.setup();
    render(
      <PartnerDesk name="РАУИ" page="home" heading="Кабинет" role={role}>
        <p>Главная</p>
      </PartnerDesk>,
    );
    expect(mobileLabels()).toEqual(tabs);
    await user.click(mobileMenuButton());
    const menu = within(mobileMenu());
    expect(menu.queryByRole('link', { name: 'Кошелёк' })).toBeNull();
    expect(menu.queryByRole('link', { name: 'Мои клиенты' })).toBeNull();
    const post = menu.queryByRole('link', { name: 'Разместить объявление' });
    if (role === 'buyer') expect(post).toBeNull();
    else expect(post?.getAttribute('href')).toBe(listingCreationPath);
  },
);

test('mobile home has a direct profile link without opening the drawer', () => {
  render(
    <PartnerDesk name="РАУИ" page="home" heading="Кабинет" role="agency">
      <p>Главная</p>
    </PartnerDesk>,
  );
  expect(
    screen.getByRole('link', { name: 'Профиль' }).getAttribute('href'),
  ).toBe('/account?section=contacts');
  expect(screen.queryByText('Кабинет партнёра')).toBeNull();
  expect(
    screen.getByRole('heading', { name: 'Кабинет', level: 1 }).tabIndex,
  ).toBe(-1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('mobile menu exposes analytics and closes on ordinary and keyboard link activation', async () => {
  const { rerender } = render(
    <PartnerDesk
      name="РАУИ"
      page="contact"
      heading="Профиль и контакты"
      role="developer"
    >
      <p>Профиль застройщика</p>
    </PartnerDesk>,
  );
  const user = userEvent.setup();
  const more = mobileMenuButton();

  expect(more.getAttribute('aria-expanded')).toBe('false');
  await user.click(more);

  const menu = mobileMenu();
  expect(menu.getAttribute('data-position')).toBe('bottom');
  expect(more.getAttribute('aria-expanded')).toBe('true');
  const analytics = within(menu).getByRole('link', {
    name: 'Аналитика компании',
  });
  expect(analytics.getAttribute('href')).toBe('/account?section=analytics');

  fireEvent.click(analytics, { ctrlKey: true });
  expect(more.getAttribute('aria-expanded')).toBe('true');
  await user.click(analytics);
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(more);
  });
  expect(more.getAttribute('aria-expanded')).toBe('false');

  rerender(
    <PartnerDesk
      name="РАУИ"
      page="analytics"
      heading="Аналитика компании"
      role="developer"
    >
      <p>Отчёт</p>
    </PartnerDesk>,
  );
  await user.click(more);
  const current = within(mobileMenu()).getByRole('link', {
    name: 'Аналитика компании',
  });
  expect(current.getAttribute('aria-current')).toBe('page');
  current.focus();
  await user.keyboard('{Enter}');
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(more);
  });
  expect(more.getAttribute('aria-expanded')).toBe('false');
});

test('Escape closes the mobile menu and restores focus to its button', async () => {
  render(
    <PartnerDesk
      name="РАУИ"
      page="home"
      heading="Кабинет застройщика"
      role="developer"
    >
      <p>Проекты</p>
    </PartnerDesk>,
  );
  const user = userEvent.setup();
  const more = mobileMenuButton();

  more.focus();
  await user.keyboard('{Enter}');
  expect(mobileMenu()).toBeTruthy();
  expect(document.activeElement).toBe(
    within(mobileMenu()).getByRole('button', { name: 'Закрыть панель' }),
  );
  await user.keyboard('{Escape}');

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(more);
  });
  expect(more.getAttribute('aria-expanded')).toBe('false');
});

test('desktop pending links remain disabled and the mobile menu omits them', async () => {
  render(
    <PartnerDesk
      name="РАУИ"
      page="home"
      heading="Кабинет застройщика"
      role="developer"
      access="pending"
    >
      <p>Проверка</p>
    </PartnerDesk>,
  );
  const navigation = screen.getByRole('navigation', {
    name: 'Разделы аккаунта',
  });
  const blocked = within(navigation).getByRole('link', {
    name: 'Аналитика компании',
  });
  expect(blocked.getAttribute('aria-disabled')).toBe('true');
  expect(blocked.getAttribute('href')).toBeNull();
  const user = userEvent.setup();
  const more = mobileMenuButton();

  const projects = within(navigation).getByRole('link', {
    name: 'Проекты застройщика',
  });
  projects.focus();
  await user.keyboard('{Enter}');
  expect(document.activeElement).toBe(projects);
  expect(more.getAttribute('aria-expanded')).toBe('false');

  await user.click(more);
  const menu = within(mobileMenu());
  expect(menu.queryByRole('link', { name: 'Аналитика компании' })).toBeNull();
  expect(menu.getByRole('link', { name: 'Проекты застройщика' })).toBeTruthy();
});
