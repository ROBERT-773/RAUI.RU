import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Avatar, StaffMedia, StaffMode } from './common';
import { Gallery } from './review';
import { previewMedia } from './preview-media';

afterEach(cleanup);

test('the preview provides its own portraits and photo resolver', () => {
  const { container } = render(
    <StaffMedia.Provider value={previewMedia}>
      <Avatar name="Мария Соколова" />
      <Gallery listing={{ title: 'Дом', photos: ['a b'] }} />
    </StaffMedia.Provider>,
  );
  expect(
    container.querySelector<HTMLElement>('.rd-avatar')?.style.backgroundImage,
  ).toContain('admin-demo-portraits.webp');
  expect(container.querySelector('img')?.getAttribute('src')).toBe(
    '/api/admin-preview?photo=a%20b',
  );
});

test('staff sees initials and images from the real moderation service', () => {
  const { container } = render(
    <StaffMode.Provider value={true}>
      <Avatar name="Мария Соколова" />
      <Gallery
        listing={{ title: 'Дом', photos: ['a'] }}
        url={(id) => '/api/v1/admin/moderation/media/' + id}
      />
    </StaffMode.Provider>,
  );
  expect(container.querySelector('.rd-avatar')?.textContent).toBe('МС');
  expect(container.querySelector('img')?.getAttribute('src')).toBe(
    '/api/v1/admin/moderation/media/a',
  );
  expect(container.innerHTML).not.toContain('admin-demo-portraits.webp');
});
