import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import PublicationLivePreview from './publication-live-preview';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('a blank heading shows only public property facts and never overwrites a custom title', () => {
  const { rerender } = render(
    <PublicationLivePreview
      category="apartment"
      attributes={{ rooms: 2, area: '50,5' }}
      title=" "
    />,
  );
  expect(screen.getByText('2-комнатная квартира, 50,5 м²')).toBeTruthy();
  for (const [category, attributes, caption] of [
    ['new_build', { rooms: 0, area: 24 }, 'Студия в новостройке, 24 м²'],
    ['room', { room_area: 15, area: 90 }, 'Комната, 15 м²'],
    ['aparthotel', { rooms: 1, area: 40 }, '1-комнатные апартаменты, 40 м²'],
    ['house', { area: 98, land_area: 700 }, 'Дом, 98 м²'],
    ['townhouse', { area: 115 }, 'Таунхаус, 115 м²'],
    ['land', { area: 900 }, 'Земельный участок, 900 м²'],
    [
      'commercial',
      { area: 90, commercial_property_type: 'Офис' },
      'Офис, 90 м²',
    ],
    [
      'commercial',
      { commercial_property_type: 'Неизвестный ввод' },
      'Коммерческая недвижимость',
    ],
    [
      'parking',
      { area: 14, parking_unit_type: 'parking_space' },
      'Машино-место, 14 м²',
    ],
  ] as const) {
    rerender(
      <PublicationLivePreview category={category} attributes={attributes} />,
    );
    expect(screen.getByText(caption)).toBeTruthy();
    rerender(
      <PublicationLivePreview
        category={category}
        attributes={attributes}
        title="С видом на реку"
      />,
    );
    expect(screen.getByText('С видом на реку')).toBeTruthy();
  }
});

test('a reopened draft distinguishes empty, processing, failed and ready covers', () => {
  const { rerender } = render(<PublicationLivePreview />);
  expect(screen.getByText('Здесь появится обложка')).toBeTruthy();
  for (const status of ['Фото обрабатываются', 'Не удалось обработать фото']) {
    rerender(<PublicationLivePreview coverStatus={status} />);
    expect(screen.getByRole('status').textContent).toBe(status);
    expect(screen.queryByText('Здесь появится обложка')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull();
  }
  const cover = { id: 'one', url: '/api/v1/media/one/small' };
  rerender(<PublicationLivePreview cover={cover} />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('img').getAttribute('src')).toBe(cover.url);
  rerender(<PublicationLivePreview />);
  expect(screen.getByText('Здесь появится обложка')).toBeTruthy();
});

test.each([
  ['/api/v1/media/one/small', '?'],
  ['/api/v1/media/edit/revision-preview/one/small?rotation=90', '&'],
])(
  'retries the same cover once and allows a manual retry for %s',
  (url, separator) => {
    const cover = { id: 'one', url, rotation: -90 };
    const { rerender } = render(<PublicationLivePreview cover={cover} />);
    const image = () => screen.getByRole('img', { name: 'Обложка объявления' });
    fireEvent.error(image());
    expect(image().getAttribute('src')).toBe(url + separator + 'retry=1');
    fireEvent.error(image());
    expect(screen.getByRole('status').textContent).toBe(
      'Не удалось загрузить обложку',
    );
    expect(screen.queryByText('Здесь появится обложка')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    const retry = screen.getByRole('button', { name: 'Повторить' });
    expect(retry.getAttribute('type')).toBe('button');
    fireEvent.click(retry);
    expect(image().getAttribute('src')).toBe(url + separator + 'retry=2');
    expect(image().style.transform).toBe('rotate(-90deg)');
    expect(image().getAttribute('data-quarter-turn')).toBe('true');
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.error(image());
    const next = { id: 'two', url: '/api/v1/media/two/small' };
    rerender(<PublicationLivePreview cover={next} />);
    expect(image().getAttribute('src')).toBe(next.url);
    expect(image().style.transform).toBe('');
    rerender(<PublicationLivePreview cover={cover} />);
    expect(image().getAttribute('src')).toBe(url);
  },
);

test('local previews keep rotation, release object URLs and never retry a blob or HEIC file', async () => {
  const createObjectURL = vi.fn(() => 'blob:local-cover');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  const jpeg = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });
  const { rerender } = render(
    <PublicationLivePreview coverFile={jpeg} localRotation={90} />,
  );
  const image = await screen.findByRole('img', { name: 'Обложка объявления' });
  expect(image.getAttribute('src')).toBe('blob:local-cover');
  expect(image.style.transform).toBe('rotate(90deg)');
  fireEvent.error(image);
  expect(screen.getByText('Обложка появится после обработки')).toBeTruthy();
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull();
  const heic = new File(['photo'], 'photo.heic', { type: 'image/heic' });
  rerender(<PublicationLivePreview coverFile={heic} />);
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:local-cover');
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole('img', { name: 'HEIC, превью после обработки' }),
  ).toBeTruthy();
});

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
