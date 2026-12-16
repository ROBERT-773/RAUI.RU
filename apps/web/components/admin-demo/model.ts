import type { Macro, Thread } from './inbox';
import type { MortgageRow } from './workbook';
export const grants = {
  photo: 'Проверка фото',
  text: 'Проверка текста',
  reports: 'Жалобы',
  chat: 'Чаты поддержки',
} as const;
export type Grant = keyof typeof grants;
export const rights = Object.keys(grants) as Grant[];
export type Tab =
  | 'overview'
  | 'moderation'
  | 'reports'
  | 'chat'
  | 'users'
  | 'team'
  | 'leads'
  | 'payments'
  | 'settings'
  | 'audit';
export type Profile = {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'moderator';
  rights: Grant[];
};
export function sections(me: Profile): Tab[] {
  const tabs: Tab[] = [];
  if (me.role === 'admin')
    return [
      'overview',
      'moderation',
      'reports',
      'chat',
      'users',
      'team',
      'leads',
      'payments',
      'audit',
      'settings',
    ];
  if (me.rights.some((key) => key === 'photo' || key === 'text'))
    tabs.push('moderation');
  if (me.rights.includes('reports')) tabs.push('reports');
  if (me.rights.includes('chat')) tabs.push('chat');
  return tabs;
}
export type Staff = Profile & {
  status: 'pending' | 'active' | 'revoked' | 'expired';
};
export type Account = {
  id: string;
  name: string;
  company: boolean;
  email: string;
  banned: boolean;
  pro: boolean;
  offers: string[];
};
export type Check = {
  id: string;
  title: string;
  address: string;
  price: string;
  author: string;
  owner: string;
  kind: 'photo' | 'text';
  reason: string;
  hint: string;
  confidence: number;
  time: string;
  photos: string[];
  description: string;
  state: 'review' | 'published' | 'rejected';
  ai: boolean;
  decision?: string;
};
export const reasons = [
  'Люди на фотографии',
  'Контакты или ссылки',
  'Некорректное описание',
  'Нецелевое фото',
  'Дублирование объявления',
];
export type Complaint = {
  reply?: string;
  id: string;
  category: string;
  object: string;
  body: string;
  reporter: string;
  date: string;
  owner: string;
  author: string;
  listingId: string;
  title: string;
  price: string;
  address: string;
  photo?: string;
  removed?: boolean;
  banned?: boolean;
  resolution?: 'withdraw' | 'ban';
  status: 'open' | 'resolved' | 'dismissed';
};
export type Payment = {
  id: string;
  name: string;
  type: string;
  amount: number;
  date: string;
  status: string;
};
export type OwnerData = {
  accounts: Account[];
  staff: Staff[];
  loans: MortgageRow[];
  payments: Payment[];
  audit: { time: string; actor: string; action: string }[];
  settings: { support: string; review: string };
};
export type Snapshot = {
  me: Profile;
  owner?: OwnerData;
  queue: Check[];
  complaints: Complaint[];
  threads: Thread[];
  macros: Macro[];
};
export const currency = (n: number) => n.toLocaleString('ru-RU') + ' ₽';
export const photoUrl = (name: string) =>
  '/api/admin-preview?photo=' + encodeURIComponent(name);
export const offerLabel = (title: string, listingId: string) =>
  title + ' · № ' + listingId;
export function visibleOffers(account: Account) {
  return account.banned ? [] : account.offers;
}
export const endpoint = '/api/admin-preview';
export type Command =
  | { op: 'invite'; email: string; rights: Grant[] }
  | { op: 'rights'; id: string; rights: Grant[] }
  | {
      op: 'revoke' | 'mail' | 'read' | 'close' | 'reopen' | 'export';
      id: string;
    }
  | { op: 'decision'; id: string; reason: string }
  | {
      op: 'report';
      id: string;
      status: 'resolved' | 'dismissed' | 'withdraw' | 'ban';
    }
  | { op: 'account'; id: string; key: 'pro' | 'banned'; enabled: boolean }
  | { op: 'reply'; id: string; text: string; requestId?: string }
  | { op: 'incoming'; id: string; text: string }
  | { op: 'macro'; id: string; title: string; text: string }
  | { op: 'settings'; support: string; review: string }
  | { op: 'login'; email: string; password: string }
  | { op: 'accept'; name: string; password: string; token: string }
  | { op: 'logout' };
export type Result = {
  view?: Snapshot;
  error?: string;
  mail?: { to: string; link: string };
};
export type Run = (cmd: Command, note?: string) => Promise<Result | undefined>;
export type Go = (tab: Tab, id?: string) => void;
export type Panel =
  | 'navigation'
  | 'search'
  | 'notifications'
  | 'invite'
  | 'team'
  | 'account'
  | 'loan'
  | 'payment'
  | 'macro'
  | 'rules'
  | 'calculator'
  | 'mail'
  | 'profile'
  | 'report'
  | 'published';
export type Open = (panel: Panel, id?: string) => void;
export function allowedReasons(kind: 'photo' | 'text'): string[] {
  return reasons.filter((_, i) =>
    kind === 'photo' ? i !== 2 : i !== 0 && i !== 3,
  );
}
export type Desk = {
  view: Snapshot;
  unreadChats: number;
  tab: Tab;
  target: string;
  run: Run;
  open: Open;
  go: Go;
  busy: boolean;
};
