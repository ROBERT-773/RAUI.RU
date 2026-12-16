import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { EditorBar } from './listing-editor-shell';
import ListingContacts from './listing-contacts';
import type { ListingTerms } from './listing-terms';

afterEach(cleanup);

test('the editor reveals a covered input on visual viewport resize without moving visible fields', () => {
  const viewport = Object.assign(new EventTarget(), {
    offsetTop: 0,
    height: 700,
  });
  vi.stubGlobal('visualViewport', viewport);
  const scroll = vi
    .spyOn(window, 'scrollBy')
    .mockImplementation(() => undefined);
  const frame = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((callback) => {
      callback(0);
      return 1;
    });
  try {
    const { container, unmount } = render(
      <article>
        <input aria-label="Название в предпросмотре" />
        <EditorBar
          form="offer"
          previewId="preview"
          photos={5}
          description="Подробное описание."
          deal="sale"
          terms={{}}
          issues={{}}
          disabled={false}
          busy={false}
          onExit={vi.fn()}
        />
      </article>,
    );
    const field = screen.getByRole('textbox');
    const bar = container.querySelector('[data-editor-bar]')!;
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 340, 250, 44),
    );
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 568, 390, 132),
    );
    field.focus();
    expect(scroll).not.toHaveBeenCalled();
    viewport.offsetTop = 20;
    viewport.height = 300;
    viewport.dispatchEvent(new Event('resize'));
    expect(scroll).toHaveBeenCalledWith({ top: 76, behavior: 'instant' });
    const error = document.createElement('small');
    error.id = 'price-error';
    field.after(error);
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', 'price-error');
    vi.spyOn(error, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 390, 240, 36),
    );
    viewport.dispatchEvent(new Event('resize'));
    expect(scroll).toHaveBeenLastCalledWith({ top: 118, behavior: 'instant' });
    unmount();
    frame.mockClear();
    viewport.dispatchEvent(new Event('resize'));
    expect(frame).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

test('the contact action matches the available phones and the two-number limit', () => {
  const contacts = (count: number) => (
    <ListingContacts
      settings={{
        canEdit: true,
        mode: 'both',
        phones: Array.from({ length: count }, (_, n) => ({
          id: String(n),
          phone: 'Телефон ' + (n + 1),
        })),
        selectedPhoneIds: [],
      }}
      disabled={false}
      onSelect={vi.fn()}
      onRetry={vi.fn()}
    />
  );
  const { rerender } = render(contacts(0));
  expect(screen.getByRole('link', { name: 'Добавить номер' })).toBeTruthy();
  rerender(contacts(1));
  expect(
    screen.getByRole('link', { name: 'Добавить второй номер' }),
  ).toBeTruthy();
  expect(screen.queryByText(/Выберите до двух номеров/)).toBeNull();
  rerender(contacts(2));
  expect(screen.queryByRole('link', { name: /Добавить/ })).toBeNull();
  expect(screen.getByText(/Выберите до двух номеров/)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Настройки связи в профиле' }),
  ).toBeTruthy();
});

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
  expect(screen.queryByText('Название')).toBeNull();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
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
