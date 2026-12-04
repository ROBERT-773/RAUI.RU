'use client';
import { useState } from 'react';
import {
  listingMediaFields,
  mediaHref,
  type ListingExternalMedia,
} from '../lib/listing-external-media';
import styles from './listing-external-media.module.css';

function playerUrl(href?: string) {
  if (!href) return;
  const url = new URL(href);
  if (url.port) return;
  if (url.hostname === 'rutube.ru') {
    const parts = url.pathname.split('/').filter(Boolean);
    const id = parts.join('/').match(/^video\/([a-f0-9]{32})$/i)?.[1];
    if (id) return 'https://rutube.ru/play/embed/' + id;
  }
  const id =
    url.hostname === 'youtu.be'
      ? url.pathname.slice(1)
      : ['www.youtube.com', 'youtube.com'].includes(url.hostname) &&
          url.pathname === '/watch'
        ? url.searchParams.get('v')
        : null;
  if (id && /^[a-zA-Z0-9_-]{11}$/.test(id))
    return 'https://www.youtube.com/embed/' + id;
}

export default function ListingExternalMediaLinks({
  media,
  initiallyOpen = false,
}: {
  initiallyOpen?: boolean;
  media?: ListingExternalMedia | undefined;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const video = mediaHref(media?.videoUrl);
  const direct = video && /\.(mp4|webm|ogv)$/i.test(new URL(video).pathname);
  const player = playerUrl(video);
  const links = listingMediaFields.flatMap(({ key, action }) => {
    const href = mediaHref(media?.[key]);
    return href ? [{ href, action }] : [];
  });
  if (!links.length) return null;
  return (
    <nav
      id="listing-video"
      aria-label="Видео и 3D-тур"
      className={styles.links}
    >
      {(direct || player) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Закрыть видео' : '▶ Видео об объекте'}
        </button>
      )}
      {direct && open && (
        <video
          aria-label="Видео об объекте"
          controls
          playsInline
          preload="metadata"
          style={{ width: '100%', maxHeight: '70vh' }}
          src={video}
        />
      )}
      {open && player && (
        <iframe
          title="Видео об объекте"
          src={player}
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          style={{ width: '100%', aspectRatio: '16/9', border: 0 }}
        />
      )}
      {links.map(({ href, action }) => (
        <a
          key={action}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={action + ' (в новой вкладке)'}
        >
          {action}
          <span aria-hidden="true">↗</span>
        </a>
      ))}
    </nav>
  );
}
