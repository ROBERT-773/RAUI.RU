import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import PartnerDesk from './partner-desk';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn().mockResolvedValue({ items: [] }),
}));

afterEach(cleanup);

test('mobile navigation closes after choosing a section and moves focus to the toggle', async () => {
  const contact = (
    <PartnerDesk
      name="РАУИ"
      page="contact"
      heading="Профиль и контакты"
      role="developer"
    >
      <p>Профиль застройщика</p>
    </PartnerDesk>
  );
  const { rerender } = render(contact);

  const navigation = screen.getByRole('navigation', {
    name: 'Разделы аккаунта',
  });
  const toggle = within(navigation).getByRole('button', {
    name: 'Разделы кабинета',
  });
  const sections = document.getElementById(
    toggle.getAttribute('aria-controls') ?? '',
  );

  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(sections?.getAttribute('data-open')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(sections?.getAttribute('data-open')).toBe('true');
  const analytics = within(navigation).getByRole('link', {
    name: 'Аналитика компании',
  });
  expect(analytics.getAttribute('href')).toBe('/account?section=analytics');
  // Cancel the test environment's default navigation after React's click handler.
  document.addEventListener('click', (event) => event.preventDefault(), {
    once: true,
  });
  fireEvent.click(analytics, { ctrlKey: true });
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  analytics.focus();
  document.addEventListener('click', (event) => event.preventDefault(), {
    once: true,
  });
  fireEvent.click(analytics);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(toggle);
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
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(
    screen.getByRole('heading', { name: 'Аналитика компании', level: 1 }),
  ).toBeTruthy();
  fireEvent.click(toggle);
  const current = within(navigation).getByRole('link', {
    name: 'Аналитика компании',
  });
  expect(current.getAttribute('aria-current')).toBe('page');
  current.focus();
  document.addEventListener('click', (event) => event.preventDefault(), {
    once: true,
  });
  await userEvent.setup().keyboard('{Enter}');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(toggle);
});

test('pending links stay locked and desktop activation does not move focus into the hidden toggle', () => {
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
  const toggle = within(navigation).getByRole('button', {
    name: 'Разделы кабинета',
  });
  const blocked = within(navigation).getByRole('link', {
    name: 'Аналитика компании',
  });
  expect(blocked.getAttribute('aria-disabled')).toBe('true');
  expect(blocked.getAttribute('href')).toBeNull();
  fireEvent.click(blocked);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');

  // The desktop stylesheet hides only the toggle and keeps the navigation visible.
  toggle.style.display = 'none';
  const projects = within(navigation).getByRole('link', {
    name: 'Проекты застройщика',
  });
  projects.focus();
  document.addEventListener('click', (event) => event.preventDefault(), {
    once: true,
  });
  fireEvent.click(projects);
  expect(document.activeElement).toBe(projects);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
});
