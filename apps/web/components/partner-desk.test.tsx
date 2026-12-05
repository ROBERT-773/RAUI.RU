import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import PartnerDesk from './partner-desk';

vi.mock('../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/client')>()),
  api: vi.fn().mockResolvedValue({ items: [] }),
}));

afterEach(cleanup);

test('the account sections start expanded and can be collapsed and reopened', () => {
  render(
    <PartnerDesk name="РАУИ" page="contact" heading="Профиль и контакты">
      <p>Профиль агентства</p>
    </PartnerDesk>,
  );

  const navigation = screen.getByRole('navigation', {
    name: 'Разделы кабинета партнёра',
  });
  const toggle = within(navigation).getByRole('button', {
    name: 'Разделы кабинета',
  });
  const sections = document.getElementById(
    toggle.getAttribute('aria-controls') ?? '',
  );

  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(sections?.getAttribute('data-open')).toBe('true');
  expect(
    within(navigation).getByRole('link', { name: 'Мои объявления' }),
  ).toBeTruthy();

  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(sections?.getAttribute('data-open')).toBe('false');

  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(sections?.getAttribute('data-open')).toBe('true');
});
