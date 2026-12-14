import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../../lib/client';
import { loadStaffSupport, replyStaffSupport } from './staff-support';

vi.mock('../../lib/client', () => ({ api: vi.fn() }));
const request = vi.mocked(api);
afterEach(() => {
  request.mockReset();
});

const ticket = {
  id: '36a1ee7a-dc65-4eab-9c46-9df5dcad824b',
  topic: 'photos',
  message: 'Можно обновить фотографии в объявлении №42816?',
  author: { displayName: 'Наталья', role: 'agent' },
  listingId: null,
  createdAt: '2026-12-10T09:05:00Z',
  reply: null,
  repliedAt: null,
  listing: null,
};
const complaint = {
  ...ticket,
  id: 'ad6b8eb2-7f6a-4bfc-812e-07543e506db8',
  topic: 'complaint',
  message: 'Не тот адрес',
  listingId: '7912f003-c725-4f4e-9af7-9632e2636712',
  listing: {
    title: 'Двушка',
    price: 60000,
    dealType: 'long_rent',
    address: 'Москва',
    author: 'Мария',
    photoId: '763369c1-26ce-4610-a69f-fa59381b9972',
  },
};

test('a reviewer without a support grant never requests any ticket', async () => {
  expect(await loadStaffSupport(['moderation.photo'])).toEqual({
    complaints: [],
    threads: [],
  });
  expect(request).not.toHaveBeenCalled();
});

test('desk follows the cursor, preserves listing and question references and marks answered chats closed', async () => {
  request.mockResolvedValueOnce({
    items: [complaint],
    nextCursor: complaint.id,
  });
  request.mockResolvedValueOnce({
    items: [
      {
        ...ticket,
        listingId: complaint.listingId,
        reply: 'Да, можно.',
        repliedAt: '2026-12-10T09:20:00Z',
      },
    ],
    nextCursor: null,
  });
  const data = await loadStaffSupport([], true);
  expect(request).toHaveBeenNthCalledWith(
    2,
    'v1/admin/support?view=desk&after=' + complaint.id,
  );
  expect(data.complaints[0]).toMatchObject({
    id: complaint.id,
    object: 'Двушка',
    listingId: complaint.listingId,
    title: 'Двушка',
    photo: '/api/v1/media/' + complaint.listing.photoId + '/small',
    status: 'open',
  });
  expect(data.threads[0]).toMatchObject({
    id: ticket.id,
    listingId: complaint.listingId,
    topic: 'Фотографии',
    closed: true,
    unread: false,
    messages: [
      { from: 'user', text: ticket.message },
      { from: 'admin', text: 'Да, можно.' },
    ],
  });
});

test('ownership is a complaint and no ticket is projected into the other department', async () => {
  request.mockResolvedValue({
    items: [{ ...complaint, topic: 'ownership', listing: null }, ticket],
    nextCursor: null,
  });
  const chats = await loadStaffSupport(['support.chat']);
  const reports = await loadStaffSupport(['support.complaints']);
  expect(chats.complaints).toEqual([]);
  expect(chats.threads.map((t) => t.id)).toEqual([ticket.id]);
  expect(reports.threads).toEqual([]);
  expect(reports.complaints.map((c) => c.id)).toEqual([complaint.id]);
  expect(reports.complaints[0]?.photo).toBeUndefined();
  expect(reports.complaints[0]?.object).toBe('Объявление недоступно');
});

test('a broken cursor cannot trigger an endless pagination loop', async () => {
  request.mockResolvedValue({ items: [ticket], nextCursor: ticket.id });
  await expect(loadStaffSupport(['support.chat'])).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});

test('reply validates the ID and the API limit before sending an authenticated request', async () => {
  await expect(replyStaffSupport('../staff', 'текст')).rejects.toThrow();
  await expect(
    replyStaffSupport(ticket.id, 'x'.repeat(2001)),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce({ answered: true });
  await replyStaffSupport(ticket.id, '  Ответ  ');
  expect(request).toHaveBeenCalledWith(
    'v1/admin/support/' + ticket.id + '/reply',
    'POST',
    { reply: 'Ответ' },
    { requireSession: true },
  );
});
