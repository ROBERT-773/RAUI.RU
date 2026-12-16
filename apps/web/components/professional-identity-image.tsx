'use client';

import Image from 'next/image';
import { type ReactNode, useState } from 'react';
import styles from './professional-identity.module.css';

export function ProfessionalIdentityImage({
  src,
  agency,
  heading,
  children,
}: {
  src: string;
  agency: boolean;
  heading: boolean;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return children;
  return (
    <Image
      className={agency ? styles.logo : styles.portrait}
      src={src}
      data-agency={heading && agency ? '' : undefined}
      width={heading ? 152 : 80}
      height={heading ? 152 : 80}
      alt={agency ? 'Логотип агентства' : 'Фото агента'}
      unoptimized
      onErrorCapture={() => setFailed(true)}
      ref={(image) => {
        // The request may already have failed before hydration.
        if (image?.complete && !image.naturalWidth) setFailed(true);
      }}
    />
  );
}
