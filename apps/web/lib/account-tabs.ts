export const accountTabs = [
  ['favorite', 'Избранное'],
  ['compare', 'Сравнение'],
  ['recent', 'История'],
  ['saved', 'Сохранённые поиски'],
  ['messages', 'Сообщения'],
  ['notifications', 'Уведомления'],
  ['subscriptions', 'Подписки'],
] as const;

export type AccountTab = (typeof accountTabs)[number][0];

export function parseAccountTab(value: unknown): AccountTab {
  return accountTabs.find(([tab]) => tab === value)?.[0] ?? 'favorite';
}
