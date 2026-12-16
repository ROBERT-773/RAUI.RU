import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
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
