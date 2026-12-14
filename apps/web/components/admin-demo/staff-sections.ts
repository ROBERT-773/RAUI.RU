import type { Grant, Tab } from './model';
export type Identity = {
  id: string;
  email: string;
  display_name?: string;
  displayName?: string;
  active: boolean;
  role: string;
  registration_approval_state: string;
  staffReadPermissions?: string[];
};
export const staffPages = {
  overview: '/admin',
  moderation: '/admin/moderation',
  reports: '/admin/reports',
  chat: '/admin/support',
  team: '/admin/staff',
  users: '/admin/search',
  audit: '/admin/audit',
  registrations: '/admin/registration-approvals',
  reviews: '/admin/reviews',
  appeals: '/admin/message-reports',
  feeds: '/admin/feeds',
  feedback: '/admin/feedback',
  status: '/admin/operations',
} as const;
export type Section = keyof typeof staffPages;
export function staffSections(user: Identity) {
  const groups: { label: string; items: Section[] }[] = [];
  const rights: Grant[] = [];
  const admin = user.role === 'admin';
  const permissions = user.staffReadPermissions ?? [];
  const enabled = (permission: string) =>
    admin || permissions.includes(permission);
  if (user.active && user.registration_approval_state === 'approved') {
    const work: Section[] = admin ? ['overview'] : [];
    if (enabled('moderation.read') || enabled('moderation.photo'))
      rights.push('photo');
    if (enabled('moderation.read') || enabled('moderation.text'))
      rights.push('text');
    if (rights.length) work.push('moderation');
    if (enabled('support.complaints')) {
      work.push('reports');
      rights.push('reports');
    }
    if (enabled('support.chat')) {
      work.push('chat');
      rights.push('chat');
    }
    if (work.length) groups.push({ label: 'Рабочее место', items: work });
    const members: Section[] = admin ? ['users', 'team'] : [];
    if (enabled('registration.read')) members.push('registrations');
    if (members.length) groups.push({ label: 'Управление', items: members });
    const other: Section[] = [];
    if (enabled('moderation.read')) other.push('reviews');
    if (admin) other.push('appeals', 'feedback', 'feeds', 'audit', 'status');
    if (other.length) groups.push({ label: 'Сервисы', items: other });
  }
  return {
    admin,
    permissions,
    rights,
    groups,
    allowed: groups.flatMap((g) => g.items),
  };
}
export type StaffTab = Extract<Tab, Section>;
export type StaffCase = {
  id: string;
  listing_id: string;
  listing_version: number;
  title?: string;
  address?: string;
  created_at: string;
  complaint_review?: boolean;
  reviewScope?: 'photo' | 'text' | 'both';
  reason?: string;
};
export function reviewTitle(
  scope: StaffCase['reviewScope'],
  title?: string | null,
  address?: string,
) {
  if (scope === 'photo') return 'Фотографии объекта';
  return title || address || 'Объявление';
}
