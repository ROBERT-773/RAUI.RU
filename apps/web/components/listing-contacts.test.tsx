import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ListingContactSettings } from '../lib/contact-settings';
import ListingContacts from './listing-contacts';

afterEach(cleanup);

function contacts(overrides: Partial<ListingContactSettings>) {
  return (
    <ListingContacts
      settings={{
        canEdit: true,
        profileMode: 'both',
        mode: 'both',
        phones: [{ id: 'main', phone: 'Номер из профиля' }],
        selectedPhoneIds: ['main'],
        ...overrides,
      }}
      disabled={false}
      onRetry={vi.fn()}
      onSelect={vi.fn()}
    />
  );
}

test('a saved contact mode never competes with the editable choice', () => {
  const { rerender } = render(contacts({}));
  expect(screen.queryByText(/Звонки и сообщения/)).toBeNull();
  rerender(contacts({ mode: 'messages' }));
  expect(screen.queryByText(/Только сообщения|При этом режиме/)).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Настройки связи в профиле' }),
  ).toBeTruthy();
  rerender(
    contacts({
      mode: 'messages',
      publicationPhoneRequired: true,
      selectedPhoneIds: [],
    }),
  );
  expect(screen.getByText(/Для подачи выберите свой номер/)).toBeTruthy();
});

test('a fixed contact mode keeps its explanation and respects private numbers', () => {
  const { rerender } = render(
    contacts({ mode: 'messages', profileMode: 'messages' }),
  );
  expect(screen.getByText(/Только сообщения/)).toBeTruthy();
  expect(screen.getByText(/При этом режиме/)).toBeTruthy();
  rerender(contacts({ mode: 'messages', canEdit: false }));
  expect(screen.getByText('Сообщение на портале')).toBeTruthy();
  expect(screen.queryByText(/Номер из профиля/)).toBeNull();
});
