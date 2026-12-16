'use client';

import { useEffect } from 'react';
import { profileListingAnchorPrefix } from '../lib/professional-listing-return';
import { teamMemberAnchorPrefix } from '../lib/professional-team';

const profileSections = new Set([
  'professional-listings',
  'professional-reviews',
  'professional-review-form',
  'agency-team',
]);

function isItemAnchor(anchor: string, prefix: string) {
  return (
    anchor.startsWith(prefix) &&
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(
      anchor.slice(prefix.length),
    )
  );
}

export default function ProfessionalProfileFocus({
  anchorPrefix,
  sectionId,
  scope,
}: {
  anchorPrefix: string | readonly string[];
  sectionId: string;
  scope: string;
}) {
  useEffect(() => {
    let frame = 0;
    const prefixes =
      typeof anchorPrefix === 'string' ? [anchorPrefix] : anchorPrefix;
    function restore() {
      const anchor = window.location.hash.slice(1);
      // On a direct deep link the router may cache the initial fragment
      // and append the selected section when the last filter is cleared.
      if (sectionId === 'professional-listings' && anchor.includes('#')) {
        const parts = anchor.split('#');
        const destination = parts.pop() ?? '';
        if (
          profileSections.has(destination) &&
          parts.every(
            (id) =>
              profileSections.has(id) ||
              isItemAnchor(id, profileListingAnchorPrefix) ||
              isItemAnchor(id, teamMemberAnchorPrefix),
          ) &&
          document.getElementById(destination)
        ) {
          window.history.replaceState(
            window.history.state,
            '',
            '#' + destination,
          );
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            if (window.location.hash !== '#' + destination) return;
            const target = document.getElementById(destination);
            target?.focus({ preventScroll: true });
            target?.scrollIntoView?.({ block: 'start' });
          });
          return;
        }
      }
      if (!prefixes.some((prefix) => isItemAnchor(anchor, prefix))) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target =
          document.getElementById(anchor) ?? document.getElementById(sectionId);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView?.({ block: 'nearest' });
      });
    }
    restore();
    window.addEventListener('hashchange', restore);
    return () => {
      window.removeEventListener('hashchange', restore);
      cancelAnimationFrame(frame);
    };
  }, [anchorPrefix, sectionId, scope]);
  return null;
}
