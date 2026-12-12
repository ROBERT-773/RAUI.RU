import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../../../lib/client';
import ListingSecondaryActions from './listing-secondary-actions';

const canonical = 'https://raui.ru/listings/listing';

vi.mock('../../../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
vi.mock('../../../components/use-listing-mark', () => ({
  useListingMark: () => ({
    actor: 'buyer',
    note: 'Сохранённая заметка',
    ownerStatus: 'other',
  }),
}));
vi.mock('../../../components/listing-location-map', () => ({
  ListingLocationPanel: ({
    id,
    focusable,
  }: {
    id: string;
    focusable: boolean;
  }) => (
    <section
      id={id}
      aria-label="Карта объекта"
      tabIndex={focusable ? -1 : undefined}
    />
  ),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

test('the mobile disclosure returns keyboard focus and the map opens at the catalog anchor', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(
    <ListingSecondaryActions
      listingId="listing"
      shareUrl={canonical}
      point={{ latitude: 55.75, longitude: 37.61 }}
      canComplain
    />,
  );
  const disclosure = screen.getByRole('button', { name: 'Действия' });
  const group = screen.getByRole('group', { name: 'Дополнительные действия' });
  expect(disclosure.getAttribute('aria-controls')).toBe(group.id);
  expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(disclosure);
  const mapButton = within(group).getByRole('button', {
    name: 'Показать на карте',
  });
  mapButton.focus();
  fireEvent.keyDown(mapButton, { key: 'Escape' });
  expect(document.activeElement).toBe(disclosure);
  expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(disclosure);
  fireEvent.click(mapButton);
  expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  const map = screen.getByRole('region', { name: 'Карта объекта' });
  expect(mapButton.getAttribute('aria-controls')).toBe('object-map');
  expect(map.id).toBe('object-map');
  expect(document.activeElement).toBe(map);
  fireEvent.click(disclosure);
  fireEvent.click(within(group).getByRole('button', { name: 'Скрыть карту' }));
  expect(screen.queryByRole('region', { name: 'Карта объекта' })).toBeNull();
  expect(document.activeElement).toBe(disclosure);
});

test('compact compare keeps the account prompt and note editing returns focus to the trigger', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === 'v1/account/collections/compare')
      throw new ApiError('Гость', 401);
    if (path === 'v1/account/listing-notes/listing')
      return { note: 'Сохранённая заметка' };
    return {};
  });
  render(
    <ListingSecondaryActions
      listingId="listing"
      shareUrl={canonical}
      canComplain={false}
    />,
  );
  const disclosure = screen.getByRole('button', { name: 'Действия' });
  fireEvent.click(disclosure);
  const compare = screen.getByRole('button', { name: 'Сравнить' });
  expect(screen.queryByRole('link', { name: /Пожаловаться/ })).toBeNull();
  fireEvent.click(compare);
  await screen.findByRole('dialog', {
    name: 'Войдите, чтобы добавить в сравнение',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
  await vi.waitFor(() => {
    expect(history.state?.rauiAccountAction).toBeUndefined();
    expect(document.activeElement).toBe(compare);
  });
  expect(disclosure.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(screen.getByRole('button', { name: 'Личная заметка' }));
  const note = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Личная заметка',
  });
  expect(note.value).toBe('Сохранённая заметка');
  await vi.waitFor(() => expect(document.activeElement).toBe(note));
  fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Личная заметка' }),
    ),
  );
});

test('shares the canonical listing link and restores focus on Escape', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(
    <ListingSecondaryActions
      listingId="listing"
      shareUrl={canonical}
      canComplain={false}
    />,
  );
  const share = screen.getByRole('button', { name: 'Поделиться объявлением' });
  fireEvent.click(share);
  const options = screen.getByRole('group', {
    name: 'Способы поделиться объявлением',
  });
  const field = within(options).getByRole<HTMLInputElement>('textbox', {
    name: 'Ссылка на объявление',
  });
  expect(field.value).toBe(canonical);
  expect(field.readOnly).toBe(true);
  expect(
    new URL(
      within(options)
        .getByRole('link', { name: 'ВКонтакте' })
        .getAttribute('href')!,
    ).searchParams.get('url'),
  ).toBe(canonical);
  expect(
    new URL(
      within(options)
        .getByRole('link', { name: 'Одноклассники' })
        .getAttribute('href')!,
    ).searchParams.get('url'),
  ).toBe(canonical);
  expect(
    new URL(
      within(options)
        .getByRole('link', { name: 'Telegram' })
        .getAttribute('href')!,
    ).searchParams.get('url'),
  ).toBe(canonical);
  expect(
    new URL(
      within(options).getByRole('link', { name: 'MAX' }).getAttribute('href')!,
    ).searchParams.get('text'),
  ).toBe(canonical);
  const copy = within(options).getByRole('button', {
    name: 'Скопировать ссылку',
  });
  fireEvent.click(copy);
  expect(await within(options).findByRole('status')).toHaveProperty(
    'textContent',
    'Ссылка скопирована.',
  );
  expect(writeText).toHaveBeenCalledWith(canonical);
  copy.focus();
  fireEvent.keyDown(copy, { key: 'Escape' });
  expect(document.activeElement).toBe(share);
  expect(
    screen.queryByRole('group', { name: 'Способы поделиться объявлением' }),
  ).toBeNull();
});

test('keeps a readable link when clipboard access fails', async () => {
  vi.stubGlobal('navigator', {
    clipboard: {
      writeText: vi.fn().mockRejectedValue(new Error('Unavailable')),
    },
  });
  render(
    <ListingSecondaryActions
      listingId="listing"
      shareUrl={canonical}
      canComplain={false}
    />,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Поделиться объявлением' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Скопировать ссылку' }));
  const input = screen.getByRole('textbox', {
    name: 'Ссылка на объявление',
  });
  expect(input).toHaveProperty('value', canonical);
  await vi.waitFor(() => expect(document.activeElement).toBe(input));
});
