import { api } from '../../lib/client';
import {
  supportTopics,
  supportUuid,
  type AdminSupportTicket,
} from '../../lib/support';
import type { Complaint } from './model';
import type { Thread } from './inbox';

type StaffTicket = AdminSupportTicket & {
  listing: {
    title: string;
    address: string;
    author: string;
    price: number;
    dealType: 'sale' | 'long_rent' | 'short_rent';
    photoId: string | null;
  } | null;
};
type Page = { items: StaffTicket[]; nextCursor: string | null };

const roles = {
  buyer: 'Покупатель',
  owner: 'Собственник',
  agent: 'Риелтор',
  agency: 'Агентство',
  developer: 'Застройщик',
  admin: 'Администратор',
} as const;
const date = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  dateStyle: 'short',
  timeStyle: 'short',
});
const time = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  timeStyle: 'short',
});
const price = new Intl.NumberFormat('ru-RU');
const rentSuffix = {
  sale: '',
  long_rent: ' / мес.',
  short_rent: ' / сутки',
};
function linkedObject(id: string) {
  return 'Объявление № ' + id.slice(0, 8).toUpperCase();
}
function toComplaint(ticket: StaffTicket): Complaint {
  const listing = ticket.listing;
  return {
    id: ticket.id,
    category: supportTopics[ticket.topic],
    object: ticket.listingId
      ? linkedObject(ticket.listingId)
      : 'Объявление не указано',
    listingId: ticket.listingId ?? '',
    body: ticket.message,
    reporter: ticket.author?.displayName || 'Гость',
    date: date.format(new Date(ticket.createdAt)),
    // The support endpoint never exposes a seller account ID to moderators.
    owner: '',
    author: listing?.author || 'Нет данных',
    title:
      listing?.title ||
      (ticket.listingId ? 'Объявление недоступно' : 'Без привязки к объекту'),
    price: listing
      ? price.format(listing.price) + ' ₽' + rentSuffix[listing.dealType]
      : '',
    address: listing?.address ?? '',
    ...(listing?.photoId &&
      supportUuid.test(listing.photoId) && {
        photo: '/api/v1/media/' + listing.photoId + '/small',
      }),
    status: ticket.reply === null ? 'open' : 'resolved',
  };
}

function toThread(ticket: StaffTicket): Thread {
  const messages: Thread['messages'] = [
    {
      from: 'user',
      text: ticket.message,
      time: time.format(new Date(ticket.createdAt)),
    },
  ];
  if (ticket.reply !== null && ticket.repliedAt) {
    messages.push({
      from: 'admin',
      text: ticket.reply,
      time: time.format(new Date(ticket.repliedAt)),
    });
  }
  return {
    id: ticket.id,
    name: ticket.author?.displayName || 'Гость',
    role: ticket.author ? roles[ticket.author.role] : 'Посетитель',
    topic:
      supportTopics[ticket.topic] +
      (ticket.listingId ? ' · ' + linkedObject(ticket.listingId) : ''),
    messages,
    unread: ticket.reply === null,
    closed: ticket.reply !== null,
  };
}

export async function loadStaffSupport(
  permissions: readonly string[],
  admin = false,
): Promise<{ complaints: Complaint[]; threads: Thread[] }> {
  const complaints: Complaint[] = [],
    threads: Thread[] = [];
  const reports = admin || permissions.includes('support.complaints');
  const chat = admin || permissions.includes('support.chat');
  if (!reports && !chat) return { complaints, threads };

  const seen = new Set<string>();
  const cursors = new Set<string>();
  const query = new URLSearchParams({ view: 'desk' });
  for (;;) {
    const page: Page = await api<Page>('v1/admin/support?' + query);
    for (const ticket of page.items) {
      if (seen.has(ticket.id)) continue;
      seen.add(ticket.id);
      if (ticket.topic === 'complaint' || ticket.topic === 'ownership') {
        if (reports) complaints.push(toComplaint(ticket));
      } else if (chat) threads.push(toThread(ticket));
    }
    if (!page.nextCursor) break;
    if (
      !supportUuid.test(page.nextCursor) ||
      page.nextCursor !== page.items.at(-1)?.id ||
      cursors.has(page.nextCursor)
    ) {
      throw new Error('Не удалось продолжить загрузку обращений.');
    }
    cursors.add(page.nextCursor);
    query.set('after', page.nextCursor);
  }
  return { complaints, threads };
}

export async function replyStaffSupport(
  id: string,
  text: string,
): Promise<void> {
  const reply = text.trim();
  if (!supportUuid.test(id)) throw new Error('Обращение не найдено.');
  if (!reply || reply.length > 2000)
    throw new Error('Введите ответ длиной от 1 до 2 000 символов.');
  await api(
    'v1/admin/support/' + id + '/reply',
    'POST',
    { reply },
    { requireSession: true },
  );
}
