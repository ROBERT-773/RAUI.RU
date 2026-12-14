import { describe, expect, it } from 'vitest';
import { staffSections, type Identity } from './staff-sections';
const member: Identity = {
  id: 'u',
  email: 'employee@example.test',
  role: 'owner',
  active: true,
  registration_approval_state: 'approved',
};
describe('staff portal navigation', () => {
  for (const [permission, section] of [
    ['moderation.photo', 'moderation'],
    ['moderation.text', 'moderation'],
    ['support.complaints', 'reports'],
    ['support.chat', 'chat'],
    ['registration.read', 'registrations'],
  ] as const) {
    it('only shows the granted work area for ' + permission, () => {
      expect(
        staffSections({ ...member, staffReadPermissions: [permission] })
          .allowed,
      ).toEqual([section]);
    });
  }
  it('does not open management for any combination of moderator scopes', () => {
    const all = [
      'moderation.photo',
      'moderation.text',
      'support.complaints',
      'support.chat',
    ];
    for (let bits = 0; bits < 16; bits++) {
      const staffReadPermissions = all.filter((_, i) => bits & (1 << i));
      const { allowed } = staffSections({ ...member, staffReadPermissions });
      expect(allowed).toEqual([
        ...(bits & 3 ? ['moderation'] : []),
        ...(bits & 4 ? ['reports'] : []),
        ...(bits & 8 ? ['chat'] : []),
      ]);
    }
  });
  it('omits empty groups on revocation and locks suspended staff', () => {
    expect(staffSections(member).groups).toEqual([]);
    expect(
      staffSections({ ...member, role: 'admin', active: false }).groups,
    ).toEqual([]);
    expect(
      staffSections({
        ...member,
        registration_approval_state: 'pending',
        staffReadPermissions: ['support.chat'],
      }).groups,
    ).toEqual([]);
  });
  it('shows rights management to the active administrator', () => {
    expect(staffSections({ ...member, role: 'admin' }).allowed).toContain(
      'team',
    );
  });
});
