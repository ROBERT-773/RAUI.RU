import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import PublicationLivePreview from './publication-live-preview';

afterEach(cleanup);

test('live preview shows only the short stay times entered by the owner', () => {
  const props = { category: 'room', deal: 'short_rent' };
  const { rerender } = render(<PublicationLivePreview {...props} />);
  expect(screen.queryByText(/Время заезда/)).toBeNull();
  const terms = { checkInTime: '15:45', checkOutTime: '00:00' };
  rerender(<PublicationLivePreview {...props} terms={terms} />);
  expect(screen.getByText('Время заезда 15:45')).toBeTruthy();
  expect(screen.getByText('Время выезда 00:00')).toBeTruthy();
  rerender(
    <PublicationLivePreview {...props} terms={terms} deal="long_rent" />,
  );
  expect(screen.queryByText(/Время заезда|Время выезда/)).toBeNull();
});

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
