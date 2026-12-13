'use client';

import { useEffect } from 'react';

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
      if (
        !prefixes.some(
          (prefix) =>
            anchor.startsWith(prefix) &&
            /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(
              anchor.slice(prefix.length),
            ),
        )
      )
        return;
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
