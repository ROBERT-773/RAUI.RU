import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import PublicPhotoGallery from './public-photo-gallery';

afterEach(cleanup);

const photos = ['first', 'second', 'third'].map((id) => ({
  src: '/api/v1/media/' + id + '/large',
  width: 960,
  height: 720,
}));

function photoPath(image: HTMLElement) {
  const src = image.getAttribute('src');
  if (!src) throw new Error('Photo has no source');
  return new URL(src, document.baseURI).pathname;
}

test('photos follow the feed order, with keyboard and button navigation', async () => {
  const user = userEvent.setup();
  render(<PublicPhotoGallery photos={photos} />);
  const image = () => screen.getByRole('img', { name: 'Фото недвижимости' });
  expect(photoPath(image())).toBe(photos[0]!.src);
  const next = screen.getByRole('button', { name: 'Следующее фото' });
  const stage = image().closest('button')!.parentElement!;
  expect(stage.contains(next)).toBe(true);
  expect(stage.contains(screen.getByText('1 из 3'))).toBe(false);
  await user.click(next);
  expect(photoPath(image())).toBe(photos[1]!.src);
  expect(screen.getByText('2 из 3')).toBeTruthy();
  await user.keyboard('{ArrowLeft}');
  await user.click(screen.getByRole('button', { name: 'Предыдущее фото' }));
  expect(photoPath(image())).toBe(photos[2]!.src);
});

test('single photo and empty listings only show applicable controls', () => {
  const { rerender } = render(<PublicPhotoGallery photos={[]} />);
  expect(screen.queryByRole('region')).toBeNull();
  rerender(<PublicPhotoGallery photos={photos.slice(0, 1)} />);
  expect(photoPath(screen.getByRole('img'))).toBe(photos[0]!.src);
  expect(
    screen.getByRole('button', { name: 'Открыть фотографию на весь экран' }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Следующее фото' })).toBeNull();
});

test('a horizontal swipe changes the photo and vertical scrolling keeps it', () => {
  render(<PublicPhotoGallery photos={photos} />);
  const image = screen.getByRole('img');
  for (const [x, y] of [
    [77, 160],
    [20, 84],
  ]) {
    fireEvent.touchStart(image, { touches: [{ clientX: 95, clientY: 80 }] });
    fireEvent.touchEnd(image, { changedTouches: [{ clientX: x, clientY: y }] });
  }
  expect(photoPath(screen.getByRole('img'))).toBe(photos[1]!.src);
});

test('thumbnails open the selected photograph, zoom toggles, navigation resets zoom and closing restores focus', async () => {
  const user = userEvent.setup();
  render(<PublicPhotoGallery photos={photos} />);
  await user.click(screen.getByRole('button', { name: 'Показать фото 2' }));
  const opener = screen.getByRole('button', {
    name: 'Открыть фотографию на весь экран',
  });
  await user.click(opener);
  const viewer = within(
    screen.getByRole('dialog', { name: 'Просмотр фотографий' }),
  );
  expect(photoPath(viewer.getByRole('img'))).toBe(photos[1]!.src);
  const fullStage = viewer.getByRole('img').parentElement!.parentElement!;
  expect(
    fullStage.contains(viewer.getByRole('button', { name: 'Предыдущее фото' })),
  ).toBe(true);
  expect(fullStage.contains(viewer.getByText('2 из 3'))).toBe(false);
  await user.click(viewer.getByRole('button', { name: 'Увеличить' }));
  expect(
    viewer
      .getByRole('button', { name: 'Уменьшить' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  await user.click(viewer.getByRole('button', { name: 'Уменьшить' }));
  await user.click(viewer.getByRole('button', { name: 'Увеличить' }));
  await user.keyboard('{ArrowRight}');
  expect(photoPath(viewer.getByRole('img'))).toBe(photos[1]!.src);
  await user.click(viewer.getByRole('button', { name: 'Следующее фото' }));
  expect(photoPath(viewer.getByRole('img'))).toBe(photos[2]!.src);
  expect(
    viewer
      .getByRole('button', { name: 'Увеличить' })
      .getAttribute('aria-pressed'),
  ).toBe('false');
  await user.click(viewer.getByRole('button', { name: 'Закрыть' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(opener);
  expect(
    screen
      .getByRole('button', { name: 'Показать фото 3' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  await user.click(opener);
  fireEvent(
    screen.getByRole('dialog'),
    new Event('cancel', { cancelable: true }),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a search result can open a specific public photo; a removed frame falls back to the cover', () => {
  const screenView = render(
    <PublicPhotoGallery photos={photos} initialSrc={photos[2]!.src} />,
  );
  expect(screen.getByText('3 из 3')).toBeTruthy();
  screenView.rerender(
    <PublicPhotoGallery
      photos={photos.slice(0, 2)}
      initialSrc={photos[2]!.src}
    />,
  );
  expect(screen.getByText('1 из 2')).toBeTruthy();
});
