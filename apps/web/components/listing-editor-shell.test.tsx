import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { EditorBar } from './listing-editor-shell';
import type { ListingTerms } from './listing-terms';

afterEach(cleanup);

test('editor checks only relevant sale, long rent and daily conditions', () => {
  const bar = (
    deal: string,
    category: string,
    terms: ListingTerms = {},
    issues: Record<string, string> = {},
  ) => (
    <EditorBar
      form="offer"
      previewId="preview"
      photos={5}
      title="Объявление"
      description="Подробное описание."
      deal={deal}
      category={category}
      terms={terms}
      issues={issues}
      busy={false}
      disabled={false}
      onExit={vi.fn()}
    />
  );
  const { rerender } = render(bar('sale', 'room'));
  const ready = () => Boolean(screen.queryByLabelText('Цена — готово'));
  expect(ready()).toBe(false);
  rerender(bar('sale', 'room', { saleType: 'direct' }));
  expect(ready()).toBe(true);
  rerender(bar('sale', 'land'));
  expect(ready()).toBe(true);
  rerender(bar('sale', 'parking', {}, { price: 'Заполните цену' }));
  expect(ready()).toBe(false);
  rerender(bar('long_rent', 'commercial'));
  expect(ready()).toBe(false);
  rerender(bar('long_rent', 'commercial', { commercialLeaseType: 'direct' }));
  expect(ready()).toBe(true);
  rerender(bar('short_rent', 'apartment', { guestCapacity: 3 }));
  expect(ready()).toBe(false);
  rerender(
    bar('short_rent', 'apartment', { guestCapacity: 3, minimumNights: 2 }),
  );
  expect(ready()).toBe(true);
});
