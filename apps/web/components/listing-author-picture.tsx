'use client';
import Image from 'next/image';
import { useState } from 'react';
import { avatarAppearance } from '../lib/avatar';
import type { ListingProfessional } from '../lib/server';
import styles from './listing-authors.module.css';

export function AuthorPicture({
  profile,
  compact = false,
}: {
  profile: Pick<ListingProfessional, 'id' | 'kind' | 'imageId' | 'name'>;
  compact?: boolean;
}) {
  const { id, imageId, name, kind } = profile;
  const [failed, setFailed] = useState('');
  const src = imageId
    ? '/api/v1/search/professionals/' +
      encodeURIComponent(id) +
      '/image/' +
      encodeURIComponent(imageId)
    : '';
  const agency = kind === 'agency';
  const { initials, background, color } = avatarAppearance(name);
  return (
    <span
      className={styles.picture}
      data-kind={kind}
      aria-hidden={compact || undefined}
    >
      {src && failed !== src ? (
        <Image
          src={src}
          width={96}
          height={96}
          alt={compact ? '' : agency ? 'Логотип агентства' : 'Фото агента'}
          unoptimized
          onErrorCapture={() => setFailed(src)}
          ref={(img) => {
            if (img?.complete && !img.naturalWidth) setFailed(src);
          }}
        />
      ) : (
        <span aria-hidden="true" style={{ backgroundColor: background, color }}>
          {initials}
        </span>
      )}
    </span>
  );
}
