import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../../lib/client';
import { StaffReview } from './staff-review';

vi.mock('../../lib/client', () => ({ api: vi.fn() }));
afterEach(cleanup);

test('photo review and enlarged gallery keep the actual API keys private and never render listing text', async () => {
  const row = {
    id: '36a1ee7a-dc65-4eab-9c46-9df5dcad824b',
    listing_id: '7912f003-c725-4f4e-9af7-9632e2636712',
    listing_version: 2,
    title: 'Закрытый заголовок',
    address: 'Закрытый адрес',
    reviewScope: 'photo' as const,
    created_at: '2026-12-10T09:05:00Z',
  };
  vi.mocked(api).mockResolvedValueOnce({
    caseId: row.id,
    listingVersion: row.listing_version,
    canDecide: true,
    reviewScope: 'photo',
    listing: {
      id: row.listing_id,
      version: 2,
      title: row.title,
      description: 'Закрытое описание',
    },
    property: { address: row.address },
    media: [{ id: 'test-photo', state: 'ready', kind: 'photo' }],
  });
  render(
    <StaffReview
      initial={row.id}
      rows={[row, { ...row, id: 'other' }]}
      admin={false}
      refresh={vi.fn()}
      restricted={vi.fn()}
    />,
  );
  const open = await screen.findByRole('button', {
    name: 'Посмотреть полный кадр',
  });
  expect(
    screen.getByText('10.12.2026, 12:05 МСК').getAttribute('datetime'),
  ).toBe(row.created_at);
  expect(api).toHaveBeenCalledWith(
    'v1/admin/moderation/' + row.id + '/materials',
  );
  expect(document.body.textContent).not.toMatch(
    /Закрыт[ыо]|7912f003|36a1ee7a/i,
  );
  fireEvent.click(open);
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Фотографии объекта');
  expect(dialog.textContent).not.toMatch(/№|Закрыт[ыо]|7912f003|36a1ee7a/i);
});

test.each(['photo', 'text', 'both'] as const)(
  'vehicle observation is a neutral note only for staff who can see photos (%s)',
  async (scope) => {
    const row = {
      id: '36a1ee7a-dc65-4eab-9c46-9df5dcad824b',
      listing_id: '7912f003-c725-4f4e-9af7-9632e2636712',
      listing_version: 2,
      title: 'Квартира',
      address: '',
      reviewScope: scope,
      created_at: '2026-12-10T09:05:00Z',
    };
    vi.mocked(api).mockResolvedValueOnce({
      caseId: row.id,
      listingVersion: row.listing_version,
      canDecide: true,
      reviewScope: scope,
      listing: {
        id: row.listing_id,
        version: 2,
        title: row.title,
        description: '',
      },
      property: { address: '' },
      media: [
        {
          id: 'plan',
          kind: 'floor_plan',
          state: 'ready',
          vehicleConfidence: 0.9,
        },
        { id: 'room', kind: 'photo', state: 'ready' },
        { id: 'yard', kind: 'photo', state: 'ready', vehicleConfidence: 0.835 },
      ],
    });
    render(
      <StaffReview
        initial={row.id}
        rows={[row]}
        admin={false}
        refresh={vi.fn()}
        restricted={vi.fn()}
      />,
    );
    const approve = await screen.findByRole('button', { name: /Одобрить/ });
    expect(approve.hasAttribute('disabled')).toBe(false);
    const note = screen.queryByRole('note', {
      name: 'Подсказка к фотографиям',
    });
    if (scope === 'text') {
      expect(note).toBeNull();
    } else {
      expect(note?.textContent).toContain('№2 (84%)');
      expect(note?.textContent).toContain('Автомобили в кадре разрешены');
      expect(note?.textContent).not.toContain('90%');
    }
    expect(screen.queryByText('Вердикт ИИ')).toBeNull();
    expect(screen.queryByText('Требуется проверка модератора')).toBeNull();
  },
);
