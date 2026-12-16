import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import NewsletterConsentPage from './newsletter/page';
import RegistrationConsentPage from './registration/page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'consent-test' }),
}));
afterEach(cleanup);

test.each([
  [
    RegistrationConsentPage,
    'Согласие на обработку персональных данных при регистрации',
    '/account?tab=notifications#registration-processing-consent',
  ],
  [
    NewsletterConsentPage,
    'Согласие на получение новостей и рекламных предложений',
    '/account?tab=notifications',
  ],
] as const)(
  'renders a separate consent document for %s',
  async (Page, title, account) => {
    render(await Page());

    expect(screen.getByRole('heading', { name: title, level: 1 })).toBeTruthy();
    expect(screen.getByText('8 декабря 2026 г.').getAttribute('datetime')).toBe(
      '2026-12-08',
    );
    expect(screen.getByText(/ООО «РАУИ», ИНН 5008060441/)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: '«Уведомления»' }).getAttribute('href'),
    ).toBe(account);
    expect(
      screen
        .getByRole('link', { name: 'Направить запрос о персональных данных' })
        .getAttribute('href'),
    ).toBe('/support?write=1&topic=other');
  },
);
