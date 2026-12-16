'use client';

import Image from 'next/image';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { api } from '../lib/client';
import type { WorkspaceAccess, WorkspaceRole } from '../lib/account-workspace';
import type { Organization } from './agency-public-profiles';

function organizations() {
  return api<Organization[]>('v1/organizations');
}

// Share only a pending membership lookup within this signed-in desk.
// The next visit or a manual retry must recheck the user's actual access.
function membershipReader() {
  let pending: Promise<Organization[]> | undefined;
  return (fresh = false) => {
    if (pending && !fresh) return pending;
    const current = organizations().finally(() => {
      if (pending === current) pending = undefined;
    });
    pending = current;
    return current;
  };
}

export function useDeskPortrait(
  userId: string | undefined,
  role: WorkspaceRole,
  access: WorkspaceAccess,
  editingCard: boolean,
) {
  const identity = useMemo(
    () => ({
      userId,
      role,
      access,
      loadOrganizations: membershipReader(),
    }),
    [userId, role, access],
  );
  const [photo, setPhoto] = useState<{
    owner: typeof identity;
    id: string;
  } | null>(null);
  const update = useCallback(
    (id: string | null) => {
      setPhoto(id ? { owner: identity, id } : null);
    },
    [identity],
  );
  const eligible =
    Boolean(userId) &&
    ((role === 'agent' && access !== 'rejected') ||
      (role === 'agency' && access === 'approved'));
  useEffect(() => {
    // The card editor already owns the current image, including changes and removal.
    if (!eligible || editingCard) return;
    let active = true;
    async function read() {
      if (identity.role === 'agency') {
        const membership = await identity.loadOrganizations();
        if (
          !active ||
          !membership.some(
            (item) =>
              item.kind === 'agency' &&
              item.active &&
              item.membership_active &&
              item.membership_role === 'owner',
          )
        )
          return null;
      }
      const { profile } = await api<{
        profile: { imageId?: string | null } | null;
      }>('v1/search/professional-profile');
      return profile?.imageId ?? null;
    }
    read()
      .catch(() => null)
      .then((id) => {
        if (active) update(id);
      });
    return () => {
      active = false;
    };
  }, [eligible, editingCard, identity, update]);
  return {
    userId,
    loadOrganizations: identity.loadOrganizations,
    imageId: eligible && photo?.owner === identity ? photo.id : null,
    sync: eligible && editingCard ? update : undefined,
  };
}

export const PersonalPortraitContext = createContext<ReturnType<
  typeof useDeskPortrait
> | null>(null);

export function useDeskOrganizations(userId: string) {
  const desk = useContext(PersonalPortraitContext);
  return desk && desk.userId === userId
    ? desk.loadOrganizations
    : organizations;
}

export function useSyncPersonalPortrait(imageId: string | null | undefined) {
  const sync = useContext(PersonalPortraitContext)?.sync;
  useEffect(() => {
    if (imageId !== undefined) sync?.(imageId);
  }, [imageId, sync]);
}

export function PersonalAvatar({
  imageId,
  initials,
}: {
  imageId: string | null;
  initials: string;
}) {
  const [failed, setFailed] = useState<string>();
  return imageId && imageId !== failed ? (
    <Image
      unoptimized
      width={42}
      height={42}
      alt=""
      src={
        '/api/v1/search/professional-profile/image/' +
        encodeURIComponent(imageId)
      }
      onError={() => setFailed(imageId)}
    />
  ) : (
    initials
  );
}
