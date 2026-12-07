import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SavedListingsList from './saved-listings-list';
import { ListingDraftContext } from './listing-form-drafts';

afterEach(cleanup);

test('offers promotion only on current published rows and labels the credit balance', () => {
  const open = vi.fn();
  render(
    <SavedListingsList
      items={[
        { id: 'active', title: 'Активная квартира', status: 'published' },
        { id: 'paused', title: 'Снятый объект', status: 'paused' },
        {
          id: 'expired',
          title: 'Истёкшее объявление',
          status: 'published',
          publication_expired: true,
        },
      ]}
      promotion={{
        balance: 10000,
        open,
        activePlacements: () => [],
        notice: '',
      }}
      loadFailed={false}
      checking={false}
      more={false}
      retryDisabled={false}
      openDisabled={false}
      loadMoreDisabled={false}
      onRetry={vi.fn()}
      onOpen={vi.fn()}
      onLoadMore={vi.fn()}
    />,
  );
  expect(screen.getByText(/10\s000 бонусов/)).toBeTruthy();
  expect(screen.getAllByRole('button', { name: /^Продвинуть:/ })).toHaveLength(
    1,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Продвинуть: Активная квартира' }),
  );
  expect(open).toHaveBeenCalledWith({
    id: 'active',
    title: 'Активная квартира',
  });
});

test('retries a failed load and opens a saved listing only when enabled', () => {
  const onRetry = vi.fn();
  const onOpen = vi.fn();
  const onLoadMore = vi.fn();
  const list = (loadFailed: boolean, openDisabled: boolean) => (
    <SavedListingsList
      items={loadFailed ? [] : [{ id: 'draft', title: '', status: 'draft' }]}
      loadFailed={loadFailed}
      checking={false}
      more={!loadFailed}
      retryDisabled={false}
      openDisabled={openDisabled}
      loadMoreDisabled={false}
      onRetry={onRetry}
      onOpen={onOpen}
      onLoadMore={onLoadMore}
    />
  );
  const { rerender } = render(list(true, false));
  expect(screen.getByRole('status').textContent).toContain(
    'Не удалось загрузить',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку объявлений' }),
  );
  expect(onRetry).toHaveBeenCalledOnce();

  rerender(list(false, true));
  fireEvent.click(screen.getByRole('button', { name: 'Без названия' }));
  expect(onOpen).not.toHaveBeenCalled();

  rerender(list(false, false));
  fireEvent.click(screen.getByRole('button', { name: 'Без названия' }));
  expect(onOpen).toHaveBeenCalledWith('draft', true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Показать ещё объявления' }),
  );
  expect(onLoadMore).toHaveBeenCalledOnce();
});

test('shows where a local draft is saved and continues the same draft from the list', () => {
  const onResume = vi.fn();
  const draft = {
    id: 'local-draft',
    version: 0,
    locallySaved: true,
    form: {
      step: 1,
      category: 'apartment',
      deal: 'rent_long',
      locality: 'Москва',
      address: 'Москва, Лесная улица, 9',
      title: '',
      price: '',
      attributes: {},
    },
  };
  render(
    <ListingDraftContext.Provider
      value={{
        drafts: [draft],
        categories: [{ code: 'apartment', name: 'Квартира' }],
        steps: ['Сделка и объект', 'Расположение'],
        loading: false,
        failed: false,
        disabled: false,
        more: false,
        message: '',
        onResume,
        onRemove: vi.fn(),
        onMore: vi.fn(),
        onRetry: vi.fn(),
      }}
    >
      <SavedListingsList
        items={[]}
        loadFailed={false}
        checking={false}
        more={false}
        retryDisabled={false}
        openDisabled={false}
        loadMoreDisabled={false}
        onRetry={vi.fn()}
        onOpen={vi.fn()}
        onLoadMore={vi.fn()}
      />
    </ListingDraftContext.Provider>,
  );

  expect(screen.getByText('Сохранено в этом браузере')).toBeTruthy();
  const resume = screen.getByRole('button', {
    name: 'Продолжить: Квартира, Москва, Лесная улица, 9',
  });
  expect(resume.textContent?.trim()).toBe('Продолжить');
  fireEvent.click(resume);
  expect(onResume).toHaveBeenCalledExactlyOnceWith(draft);
});
