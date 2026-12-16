import { afterEach, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProfessionalIdentity } from './professional-identity';

afterEach(cleanup);
test('a missing portrait uses initials in the public profile', () => {
  render(
    <ProfessionalIdentity
      profile={{
        kind: 'agent',
        id: 'person',
        name: 'Анна Котова',
        imageId: null,
      }}
      heading
    />,
  );
  expect(
    screen.getByRole('heading', { level: 1, name: 'Анна Котова' }),
  ).toBeTruthy();
  expect(screen.getByText('Агент по недвижимости')).toBeTruthy();
  expect(screen.queryByText(/На РАУИ с/)).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});

test.each([
  ['agent', 'Анна Котова', 'Фото агента', 'АК'],
  ['agency', 'Северный дом', 'Логотип агентства', 'СД'],
] as const)(
  'a broken %s image falls back to initials until replaced',
  (kind, name, alt, initials) => {
    const identity = (imageId: string) => (
      <ProfessionalIdentity
        profile={{ kind, id: 'one', name, imageId }}
        heading
      />
    );
    const { rerender } = render(identity('old'));
    fireEvent.error(screen.getByRole('img', { name: alt }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(initials).getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('heading', { name })).toBeTruthy();
    rerender(identity('new'));
    expect(screen.queryByText(initials)).toBeNull();
    expect(
      screen.getByRole('img', { name: alt }).getAttribute('src'),
    ).toContain('/one/image/new');
  },
);
