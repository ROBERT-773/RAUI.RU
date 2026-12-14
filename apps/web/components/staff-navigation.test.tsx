import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import StaffNavigation from './staff-navigation';

afterEach(cleanup);

test.each([
  { permissions: ['support.chat'], paths: ['/admin/support'] },
  {
    permissions: [
      'moderation.text',
      'moderation.photo',
      'support.complaints',
      'support.chat',
    ],
    paths: ['/admin/moderation', '/admin/reports', '/admin/support'],
  },
  { permissions: ['moderation.read'], paths: ['/admin/moderation'] },
  {
    permissions: ['registration.read'],
    paths: ['/admin/registration-approvals'],
  },
  {
    permissions: ['moderation.read', 'registration.read'],
    paths: ['/admin/moderation', '/admin/registration-approvals'],
  },
  { permissions: ['moderation.decide', 'registration.decide'], paths: [] },
  { permissions: [], paths: [] },
])('shows the queues granted to a staff member ($permissions)', (example) => {
  render(
    <StaffNavigation role="buyer" staffReadPermissions={example.permissions} />,
  );
  expect(
    screen.queryAllByRole('link').map((link) => link.getAttribute('href')),
  ).toEqual(example.paths);
  expect(screen.queryAllByRole('navigation')).toHaveLength(
    example.paths.length ? 1 : 0,
  );
});

test('keeps all administrator destinations for existing sessions', () => {
  render(<StaffNavigation role="admin" />);
  expect(
    screen.getByRole('navigation', { name: 'Разделы администратора' }),
  ).toBeTruthy();
  expect(
    screen.getAllByRole('link').map((link) => link.getAttribute('href')),
  ).toEqual([
    '/admin/moderation',
    '/admin/registration-approvals',
    '/admin/search',
    '/admin/staff',
    '/admin/feeds',
    '/admin/reports',
    '/admin/support',
    '/admin/feedback',
    '/admin/audit',
    '/admin/operations',
  ]);
});
