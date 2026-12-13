import type { AccountTab } from './account-tabs';

export const workspaceTitles = {
  buyer: 'Кабинет покупателя',
  owner: 'Кабинет собственника',
  agent: 'Кабинет риелтора',
  agency: 'Кабинет агентства',
  developer: 'Кабинет застройщика',
} as const;
export type WorkspaceRole = keyof typeof workspaceTitles;
export type WorkspaceAccess = 'approved' | 'pending' | 'rejected';
export function isWorkspaceRole(role: string): role is WorkspaceRole {
  return Object.hasOwn(workspaceTitles, role);
}
export function canReadAccountTab(
  role: string,
  access: WorkspaceAccess | undefined,
  tab: AccountTab,
) {
  if (!access || access === 'approved') return true;
  return (
    role === 'buyer' &&
    access === 'pending' &&
    ['favorite', 'compare', 'recent', 'saved'].includes(tab)
  );
}

export const sessionExpired = (error: unknown) =>
  error instanceof Error && 'status' in error && error.status === 401;
