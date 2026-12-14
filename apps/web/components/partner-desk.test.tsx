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

function mobileMenuButton() {
  return within(
    screen.getByRole('navigation', { name: 'Быстрая навигация кабинета' }),
  ).getByRole('button', { name: 'Ещё' });
}

function mobileMenu() {
  return screen.getByRole('dialog', { name: 'Разделы кабинета' });
}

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
