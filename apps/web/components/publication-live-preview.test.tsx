import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import PublicationLivePreview from './publication-live-preview';

afterEach(cleanup);

test('live preview shows the offered room size and caps inline description edits at 3000', () => {
  render(
    <PublicationLivePreview
      category="room"
      deal="sale"
      price={2400000}
      attributes={{ area: 63, room_area: 16, rooms: 99, rooms_in_apartment: 3 }}
      edit={{
        title: vi.fn(),
        price: vi.fn(),
        description: vi.fn(),
        titleLimit: 200,
        descriptionLimit: 10000,
      }}
    />,
  );
  expect(screen.getByText('Комната 16 м²')).toBeTruthy();
  expect(screen.getByText(/150\s000\s₽\/м²/)).toBeTruthy();
  expect(screen.getByText('3 комн. в квартире')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Редактировать описание' }),
  );
  expect(screen.getByLabelText('Описание в предпросмотре')).toHaveProperty(
    'maxLength',
    3000,
  );
});
