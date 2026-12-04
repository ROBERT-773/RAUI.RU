import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ListingUploadControl from './listing-upload-controls';

afterEach(cleanup);

test('a disabled photo control ignores drops while an enabled floor plan accepts a file', () => {
  const onPhotos = vi.fn();
  const onPlan = vi.fn();
  render(
    <>
      <ListingUploadControl kind="photo" disabled onFiles={onPhotos} />
      <ListingUploadControl
        kind="floor_plan"
        disabled={false}
        onFiles={onPlan}
      />
    </>,
  );
  const photo = screen.getByLabelText<HTMLInputElement>('Добавить фотографию');
  const plan = screen.getByLabelText<HTMLInputElement>('Добавить планировку');
  const file = new File(['image'], 'plan.png', { type: 'image/png' });
  expect(photo.disabled).toBe(true);
  expect(plan.disabled).toBe(false);
  expect(plan.multiple).toBe(false);
  fireEvent.drop(screen.getByRole('group', { name: 'Загрузка фотографий' }), {
    dataTransfer: { files: [file] },
  });
  expect(onPhotos).not.toHaveBeenCalled();
  fireEvent.change(plan, { target: { files: [file] } });
  expect(onPlan).toHaveBeenCalledExactlyOnceWith([file]);
});
