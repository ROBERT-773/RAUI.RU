import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import SavedListingsList from './saved-listings-list';
import { ListingDraftContext } from './listing-form-drafts';

afterEach(cleanup);

const listDefaults = {
  loadFailed: false,
  checking: false,
  more: false,
  retryDisabled: false,
  openDisabled: false,
  loadMoreDisabled: false,
  onRetry: vi.fn(),
  onOpen: vi.fn(),
  onLoadMore: vi.fn(),
};

test.each(['grid', 'table'] as const)(
  'edits the correct price from the %s action menu and restores focus on cancel and save',
  async (view) => {
    const change = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const listing = {
      id: 'one',
      title: 'Квартира',
      status: 'published',
      price: '6500000',
      version: 3,
    };
    render(
      <SavedListingsList
        {...listDefaults}
        inventory
        view={view}
        items={[{ ...listing, id: 'two', title: 'Дом' }, listing]}
        onPriceChange={change}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Действия: Квартира' });
    const price = { name: 'Изменить цену: Квартира' };
    const edit = () => {
      expect(screen.queryByRole('button', price)).toBeNull();
      fireEvent.click(trigger);
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', price),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      const field = screen.getByRole('spinbutton') as HTMLInputElement;
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('6500000');
      return field;
    };
    fireEvent.keyDown(edit(), { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
    edit();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(document.activeElement).toBe(trigger);
    expect(change).not.toHaveBeenCalled();
    const field = edit();
    fireEvent.change(field, { target: { value: '6100000' } });
    const save = screen.getByRole('button', { name: 'Сохранить цену' });
    fireEvent.click(save);
    await waitFor(() =>
      expect(change).toHaveBeenCalledExactlyOnceWith('one', 3, 6100000),
    );
    expect(field.value).toBe('6100000');
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  },
);

test('does not save a stale price or offer actions on a read-only row', () => {
  const change = vi.fn();
  const renderList = (version: number, readOnly = false) => (
    <SavedListingsList
      {...listDefaults}
      readOnly={readOnly}
      items={[
        {
          id: 'one',
          title: 'Квартира',
          status: 'published',
          version,
          price: '100',
        },
      ]}
      onPriceChange={change}
    />
  );
  const { rerender } = render(renderList(2));
  const actions = { name: 'Действия: Квартира' };
  fireEvent.click(screen.getByRole('button', actions));
  fireEvent.click(
    screen.getByRole('button', { name: 'Изменить цену: Квартира' }),
  );
  rerender(renderList(3));
  fireEvent.submit(
    screen.getByRole('form', { name: 'Цена объявления: Квартира' }),
  );
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
  rerender(renderList(3, true));
  fireEvent.click(screen.getByRole('button', actions));
  expect(screen.queryByRole('button', { name: /Изменить цену/ })).toBeNull();
});

test('keeps recent counts until recorded activity arrives, including zero, and handles a refresh', () => {
  const item = {
    id: 'one',
    title: 'Квартира',
    status: 'published',
    views: 12,
    contact_reveals: 1,
  };
  const { rerender } = render(
    <SavedListingsList {...listDefaults} items={[item]} />,
  );
  const counts = () => {
    const stats = screen.getByLabelText('Статистика объявления', {
      selector: 'dl',
    });
    expect(stats.closest('details')).toBeNull();
    return within(stats)
      .getAllByRole('definition')
      .map((item) => item.textContent);
  };
  expect(counts()).toEqual(['12', '1', 'н/д']);
  expect(screen.getByTitle('Просмотры · За 14 дней')).toBeTruthy();
  expect(screen.getByTitle('Открытия телефона · За 14 дней')).toBeTruthy();
  rerender(
    <SavedListingsList
      {...listDefaults}
      items={[{ ...item, lifetime_inquiries: 0 }]}
    />,
  );
  expect(counts()).toEqual(['12', '1', 'н/д']);
  rerender(
    <SavedListingsList
      {...listDefaults}
      items={[
        {
          ...item,
          recorded_views: 0,
          recorded_call_clicks: 0,
          recorded_favorite_additions: 6,
          favorites: 0,
        },
      ]}
    />,
  );
  expect(counts()).toEqual(['0', '0', '0']);
  expect(screen.getByTitle('Сейчас в избранном · Сейчас')).toBeTruthy();
  expect(screen.queryByTitle('Открытия телефона · За 14 дней')).toBeNull();
  rerender(<SavedListingsList {...listDefaults} items={[item]} />);
  expect(counts()).toEqual(['12', '1', 'н/д']);
  expect(screen.getByTitle('Открытия телефона · За 14 дней')).toBeTruthy();
});

test.each(['grid', 'table'] as const)(
  'shows zero views and phone reveals alongside partial recorded counts in %s',
  (view) => {
    const onOpen = vi.fn();
    render(
      <SavedListingsList
        {...listDefaults}
        onOpen={onOpen}
        inventory
        view={view}
        items={[
          {
            id: 'one',
            title: 'Квартира',
            status: 'published',
            views: 0,
            contact_reveals: 4,
            lifetime_inquiries: 1,
          },
        ]}
      />,
    );
    const stats = screen.getByLabelText('Статистика объявления', {
      selector: 'dl',
    });
    expect(
      within(stats)
        .getAllByRole('definition')
        .map((item) => item.textContent),
    ).toEqual(['0', '4', 'н/д']);
    expect(
      within(stats).getByTitle('Открытия телефона · За 14 дней'),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Редактировать объявление: Квартира',
      }),
    );
    expect(onOpen).toHaveBeenCalledWith('one', true);
  },
);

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
  expect(screen.queryByRole('button', { name: /^Продвинуть:/ })).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Действия: Активная квартира' }),
  );
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Продвинуть: Активная квартира',
    }),
  );
  expect(open).toHaveBeenCalledWith({
    id: 'active',
    title: 'Активная квартира',
  });
});

test('opens the same listing by its cover and restores focus after closing its menu', () => {
  const onOpen = vi.fn();
  render(
    <SavedListingsList
      inventory
      items={[
        {
          id: 'one',
          title: 'Квартира',
          status: 'published',
          cover_photo_id: 'photo',
        },
      ]}
      loadFailed={false}
      checking={false}
      more={false}
      retryDisabled={false}
      openDisabled={false}
      loadMoreDisabled={false}
      onRetry={vi.fn()}
      onOpen={onOpen}
      onLoadMore={vi.fn()}
    />,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Открыть карточку: Квартира' }),
  );
  expect(onOpen).toHaveBeenLastCalledWith('one', false);
  const trigger = screen.getByRole('button', { name: 'Действия: Квартира' });
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Действия: Квартира' });
  expect(
    within(dialog).getByRole('button', { name: 'Открыть карточку: Квартира' }),
  ).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть меню' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('shows attributed metrics and a metro line mark in the inventory row', () => {
  render(
    <SavedListingsList
      inventory
      items={[
        {
          id: 'one',
          title: 'Квартира',
          status: 'published',
          recorded_views: 26,
          lifetime_inquiries: 2,
          recorded_favorite_additions: 0,
          recorded_call_clicks: 5,
          cabinet_locality: 'Москва',
          cabinet_metro: [{ name: 'Физтех', walk_minutes: 8 }],
        },
      ]}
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
  const statistics = screen.getByLabelText('Статистика объявления', {
    selector: 'dl',
  });
  expect(
    statistics.querySelectorAll('dt svg[aria-hidden="true"]'),
  ).toHaveLength(3);
  expect(
    within(statistics)
      .getAllByRole('definition')
      .map((item) => item.textContent),
  ).toEqual(['26', '5', '0']);
  expect(
    within(statistics).getByTitle('Просмотры · Доступный период'),
  ).toBeTruthy();
  expect(
    within(statistics).getByTitle(
      'Нажатия кнопки «Позвонить» · С начала учёта',
    ),
  ).toBeTruthy();
  expect(
    within(statistics).getByTitle('Добавления в избранное · С начала учёта'),
  ).toBeTruthy();
  const metro = screen.getByRole('list', { name: 'Метро и МЦД' });
  expect(within(metro).getByText('М')).toBeTruthy();
  expect(within(metro).getByText('Физтех')).toBeTruthy();
  expect(within(metro).queryByText('Метро Физтех')).toBeNull();
});

test.each([
  { inventory: true, view: 'grid' },
  { inventory: true, view: 'table' },
  { inventory: false, view: 'table' },
] as const)(
  'opens only authorized reports from $view (inventory $inventory)',
  (layout) => {
    const onActivity = vi.fn();
    const props = {
      ...listDefaults,
      ...layout,
      items: [
        {
          id: 'one',
          title: 'Квартира',
          status: 'published',
          canViewActivity: true,
        },
        {
          id: 'two',
          title: 'Дом',
          status: 'published',
          canViewActivity: false,
        },
        {
          id: 'three',
          title: 'Черновик',
          status: 'draft',
          canViewActivity: true,
        },
      ],
      onActivity,
    };
    const { rerender } = render(<SavedListingsList {...props} />);
    const direct = { name: /^Открыть статистику:/ };
    const button = screen.getByRole('button', direct);
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(button);
    expect(onActivity).toHaveBeenCalledExactlyOnceWith('one');
    rerender(<SavedListingsList {...props} openDisabled />);
    expect(screen.queryByRole('button', direct)).toBeNull();
    rerender(<SavedListingsList {...props} readOnly />);
    expect(screen.queryByRole('button', direct)).toBeNull();
  },
);

test.each([false, true])(
  'activity respects read-only inventory (%s)',
  (readOnly) => {
    const onActivity = vi.fn();
    render(
      <SavedListingsList
        readOnly={readOnly}
        items={[
          {
            id: 'own',
            title: 'Квартира',
            status: 'published',
            canViewActivity: true,
          },
        ]}
        loadFailed={false}
        checking={false}
        more={false}
        retryDisabled={false}
        openDisabled={false}
        loadMoreDisabled={false}
        onRetry={vi.fn()}
        onOpen={vi.fn()}
        onActivity={onActivity}
        onLoadMore={vi.fn()}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Действия: Квартира' });
    fireEvent.click(trigger);
    const menu = within(screen.getByRole('dialog'));
    const activity = menu.queryByRole('button', {
      name: 'Статистика объявления: Квартира',
    });
    if (readOnly) {
      expect(activity).toBeNull();
      expect(onActivity).not.toHaveBeenCalled();
    } else {
      expect(activity).toBeTruthy();
      fireEvent.click(activity!);
      expect(document.activeElement).toBe(trigger);
      expect(onActivity).toHaveBeenCalledExactlyOnceWith('own');
    }
  },
);

test('room price per metre in the cabinet uses room_area and never the flat area', () => {
  const room = {
    id: 'room',
    title: 'Комната',
    status: 'published',
    category_code: 'room',
    deal_type: 'sale',
    price: '2400000',
    area: '63',
  };
  const { rerender } = render(
    <SavedListingsList {...listDefaults} inventory items={[room]} />,
  );
  expect(screen.queryByText(/₽\/м²/)).toBeNull();
  rerender(
    <SavedListingsList
      {...listDefaults}
      inventory
      items={[{ ...room, room_area: '16' }]}
    />,
  );
  expect(screen.getByText(/150\s000\s₽\/м²/)).toBeTruthy();
});

test('omits the commission column when no listing has a commission', () => {
  render(
    <SavedListingsList
      {...listDefaults}
      inventory
      items={[
        {
          id: 'one',
          title: 'Квартира',
          status: 'published',
          price: '55000',
          deal_type: 'long_rent',
          terms: { deposit: 55000 },
        },
      ]}
    />,
  );
  const table = within(
    screen.getByRole('table', { name: 'Список объявлений' }),
  );
  expect(table.queryByRole('columnheader', { name: 'Комиссия' })).toBeNull();
  expect(table.getAllByRole('columnheader')).toHaveLength(7);
  expect(table.getAllByRole('cell')).toHaveLength(7);
  expect(table.getByText(/Залог: 55\s000 ₽/)).toBeTruthy();
});

test('keeps object, price, commission and status aligned with their headers in a mixed inventory', () => {
  const address = 'Долгопрудный, Примерная улица, 73';
  render(
    <SavedListingsList
      inventory
      items={[
        {
          id: 'one',
          title: '2-комн. квартира, 60,4 м², Примерная улица, 73',
          address,
          status: 'published',
          version: 3,
          deal_type: 'sale',
          price: '14194000',
          area: '60.4',
          living_area: '34.5',
          rooms: '2',
          floor: '5',
          floors: '12',
          terms: { commission: 25, deposit: 55000 },
          cabinet_locality: 'Долгопрудный',
          cabinet_latitude: 55.934,
          cabinet_longitude: 37.52,
          cabinet_metro: [
            { name: 'Долгопрудная', walk_minutes: 9 },
            { name: 'Водники', transit_minutes: 14 },
            { name: 'Новодачная' },
            { name: 'Физтех' },
          ],
        },
        { id: 'two', title: 'Квартира', status: 'draft', version: 1 },
      ]}
      loadFailed={false}
      checking={false}
      more={false}
      retryDisabled={false}
      openDisabled={false}
      loadMoreDisabled={false}
      onRetry={vi.fn()}
      onOpen={vi.fn()}
      onLoadMore={vi.fn()}
      onBulkAction={vi.fn()}
    />,
  );
  const identity = screen
    .getByRole('button', { name: '2-комн. квартира, 60,4 м²' })
    .closest('td');
  expect(identity).toBeTruthy();
  expect(
    identity && within(identity).getAllByText(/Примерная улица/),
  ).toHaveLength(1);
  expect(identity && within(identity).getByText(address)).toBeTruthy();
  const stations = screen.getByRole('list', { name: 'Метро и МЦД' });
  expect(within(stations).getByText(/Долгопрудная/)).toBeTruthy();
  expect(within(stations).getByText('9 мин пешком')).toBeTruthy();
  expect(within(stations).getByText('14 мин на транспорте')).toBeTruthy();
  expect(within(stations).queryByText(/Физтех/)).toBeNull();
  const headings = screen
    .getAllByRole('columnheader')
    .map((th) => th.textContent?.trim());
  expect(headings).toEqual([
    'Объект',
    'Тип',
    'Площадь (м²)',
    'Комнаты',
    'Этаж',
    'Цена',
    'Комиссия',
    'Действия',
  ]);
  const cells = within(identity!.closest('tr')!).getAllByRole('cell');
  expect(cells).toHaveLength(headings.length);
  const cell = (heading: string) => cells[headings.indexOf(heading)]!;
  expect(cell('Объект')).toBe(identity);
  expect(cell('Площадь (м²)').textContent).toMatch(/60[,.]4/);
  expect(cell('Площадь (м²)').textContent).toMatch(/34[,.]5/);
  expect(cell('Комнаты').textContent?.trim()).toBe('2');
  expect(cell('Этаж').textContent).toMatch(/Этаж:\s*5\/12/);
  expect(cell('Цена').textContent).toMatch(/14\s194\s000\s₽/);
  expect(cell('Комиссия').textContent?.trim()).toBe('25%');
  expect(within(cell('Объект')).getByText('Опубликовано')).toBeTruthy();
  expect(within(cell('Цена')).queryByText(/Залог: 55\s000 ₽/)).toBeNull();
  expect(
    screen.getAllByRole('list', { name: 'Цена за площадь и условия' }),
  ).toHaveLength(1);
  expect(within(cell('Цена')).getByText(/235\s000\s₽\/м²/)).toBeTruthy();
});

test('uses a single grouped command and reports only the confirmed date updates', async () => {
  const onBulkAction = vi.fn().mockResolvedValue({
    action: 'renew',
    total: 2,
    applied: 1,
    items: [
      { id: 'one', title: 'Квартира', outcome: 'applied' },
      {
        id: 'two',
        title: 'Дача',
        outcome: 'skipped',
        reason: 'Объявление на модерации.',
      },
    ],
  });
  render(
    <SavedListingsList
      inventory
      items={[
        { id: 'one', title: 'Квартира', status: 'published', version: 3 },
        { id: 'two', title: 'Дача', status: 'moderation', version: 1 },
      ]}
      loadFailed={false}
      checking={false}
      more={false}
      retryDisabled={false}
      openDisabled={false}
      loadMoreDisabled={false}
      onRetry={vi.fn()}
      onOpen={vi.fn()}
      onLoadMore={vi.fn()}
      onBulkAction={onBulkAction}
    />,
  );
  expect(
    screen.queryByRole('button', { name: 'Обновить дату размещения' }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Выбрать все показанные' }),
  );
  expect(screen.getByText('Выбрано 2')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Обновить дату размещения' }),
  );
  expect(onBulkAction).toHaveBeenCalledExactlyOnceWith('renew', ['one', 'two']);
  expect(await screen.findByText(/1 из 2/)).toBeTruthy();
  expect(screen.getByText('Выбрано 1')).toBeTruthy();
  expect(
    (
      screen.getByRole('checkbox', {
        name: 'Выбрать: Дача',
      }) as HTMLInputElement
    ).checked,
  ).toBe(true);
});

test('preserves the selected deal and needs-action status when searching the inventory', () => {
  const search = vi.fn();
  render(
    <SavedListingsList
      inventory
      items={[]}
      filters="deal=sale&status=needs_action"
      loadFailed={false}
      checking={false}
      more={false}
      retryDisabled={false}
      openDisabled={false}
      loadMoreDisabled={false}
      onRetry={vi.fn()}
      onOpen={vi.fn()}
      onLoadMore={vi.fn()}
      onSearch={search}
    />,
  );
  expect(screen.queryByLabelText('Фильтр по сделке')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'Сокол' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Найти объявления' }));
  const applied = new URLSearchParams(search.mock.calls[0]?.[0]);
  expect(applied.get('q')).toBe('Сокол');
  expect(applied.get('deal')).toBe('sale');
  expect(applied.get('status')).toBe('needs_action');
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
  const onRemove = vi.fn();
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
        onRemove,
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
  expect(
    screen.queryByRole('button', { name: /^Удалить черновик/ }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Действия:/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Удалить черновик/ }));
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(
    draft,
    'Квартира, Москва, Лесная улица, 9',
  );
});
