'use client';

import Image from 'next/image';
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent,
} from 'react';
import styles from './public-photo-gallery.module.css';

type Photo = {
  src: string;
  thumbnail?: string;
  width: number;
  height: number;
  alt?: string;
};

export default function PublicPhotoGallery({
  photos,
  initialSrc,
}: {
  photos: Photo[];
  initialSrc?: string | undefined;
}) {
  const [selected, setSelected] = useState(initialSrc);
  const [expanded, setExpanded] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const index = Math.max(
    0,
    photos.findIndex((item) => item.src === selected),
  );
  const photo = photos[index];
  const galleryKey = photos[0]?.src;
  useLayoutEffect(() => {
    if (!galleryKey) return;
    function syncToHistory() {
      const open = window.history.state?.rauiPhotoViewer === galleryKey;
      setExpanded(open);
      if (!open) setZoomed(false);
    }
    syncToHistory();
    window.addEventListener('popstate', syncToHistory);
    return () => window.removeEventListener('popstate', syncToHistory);
  }, [galleryKey]);
  const multiple = photos.length > 1;
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!expanded || !node) return;
    if (typeof node.showModal === 'function') node.showModal();
    else node.open = true;
    const returnFocus = opener.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      if (node.open && typeof node.close === 'function') node.close();
      document.body.style.overflow = previous;
      returnFocus?.focus({ preventScroll: true });
    };
  }, [expanded]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (element) {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
    }
  }, [zoomed]);
  useLayoutEffect(() => {
    const strip = thumbs.current;
    const active = strip?.children[index];
    if (!strip || !(active instanceof HTMLElement)) return;
    const left = active.offsetLeft;
    if (left < strip.scrollLeft) strip.scrollLeft = left;
    else if (left + active.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = left + active.offsetWidth - strip.clientWidth;
  }, [index]);
  if (!photo) return null;
  const src = photo.src;
  const failed = failedSrc === src;
  const waiting = !failed && loadedSrc !== src;
  function fail() {
    setFailedSrc(src);
    setZoomed(false);
  }
  function retry() {
    setLoadedSrc(null);
    setFailedSrc(null);
  }

  function select(src: string) {
    setSelected(src);
    setZoomed(false);
    setFailedSrc(null);
  }
  function move(step: number) {
    select(photos[(index + step + photos.length) % photos.length]!.src);
  }
  function open() {
    if (window.history.state?.rauiPhotoViewer !== galleryKey)
      window.history.pushState(
        { ...window.history.state, rauiPhotoViewer: galleryKey },
        '',
      );
    setExpanded(true);
  }
  function close() {
    if (window.history.state?.rauiPhotoViewer === galleryKey)
      window.history.back();
    setExpanded(false);
    setZoomed(false);
  }
  function startSwipe(event: TouchEvent) {
    const point = event.touches[0];
    touch.current =
      multiple && !zoomed && event.touches.length === 1 && point
        ? { x: point.clientX, y: point.clientY }
        : null;
  }
  function endSwipe(event: TouchEvent) {
    const start = touch.current;
    touch.current = null;
    const end = event.changedTouches[0];
    if (!start || !end || event.touches.length) return;
    const dx = end.clientX - start.x;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(end.clientY - start.y)) {
      event.preventDefault();
      move(dx < 0 ? 1 : -1);
    }
  }
  const count = index + 1 + ' из ' + photos.length;
  const navigation = multiple && (
    <div
      className={styles.arrowLayer}
      style={{ '--photo-ratio': photo.width / photo.height } as CSSProperties}
    >
      <div
        className={
          failed || zoomed
            ? styles.arrowRail + ' ' + styles.fullRail
            : styles.arrowRail
        }
      >
        <button
          className={styles.previous}
          type="button"
          aria-label="Предыдущее фото"
          onClick={() => move(-1)}
        />
        <button
          className={styles.next}
          type="button"
          aria-label="Следующее фото"
          onClick={() => move(1)}
        />
      </div>
    </div>
  );
  return (
    <section
      className={styles.gallery}
      aria-label="Фотографии"
      onKeyDown={(event) => {
        if (
          expanded &&
          zoomed &&
          viewport.current &&
          ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
            event.key,
          )
        ) {
          event.preventDefault();
          const pane = viewport.current;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
            pane.scrollLeft +=
              (event.key === 'ArrowRight' ? 1 : -1) *
              Math.max(48, pane.clientWidth / 5);
          else
            pane.scrollTop +=
              (event.key === 'ArrowDown' ? 1 : -1) *
              Math.max(48, pane.clientHeight / 5);
          return;
        }
        if (
          !multiple ||
          zoomed ||
          !['ArrowLeft', 'ArrowRight'].includes(event.key)
        )
          return;
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
      }}
    >
      <div className={styles.stage}>
        <button
          ref={opener}
          type="button"
          className={styles.opener}
          aria-label={
            failed
              ? 'Повторить загрузку фотографии'
              : 'Открыть фотографию на весь экран'
          }
          aria-haspopup={failed ? undefined : 'dialog'}
          onClick={failed ? retry : open}
          onTouchStart={startSwipe}
          onTouchEnd={endSwipe}
          onTouchCancel={() => {
            touch.current = null;
          }}
        >
          {failed ? (
            <span className={styles.failure}>
              <span>Не удалось загрузить фото</span>
              <span className={styles.retry}>Повторить загрузку</span>
            </span>
          ) : (
            <>
              <Image
                key={src}
                className={styles.photo}
                src={photo.src}
                alt={photo.alt ?? 'Фото недвижимости'}
                width={photo.width}
                height={photo.height}
                sizes="(max-width: 832px) 100vw, 60vw"
                loading="eager"
                fetchPriority="high"
                unoptimized
                onLoad={() => setLoadedSrc(src)}
                onError={fail}
              />
              {waiting && (
                <span className={styles.loading} role="status">
                  Загружаем фото…
                </span>
              )}
            </>
          )}
        </button>
        {!expanded && navigation}
      </div>
      {multiple && (
        <div className={styles.galleryMeta}>
          <div
            ref={thumbs}
            className={styles.thumbs}
            role="group"
            aria-label="Миниатюры фотографий"
          >
            {photos.map((item, position) => (
              <button
                key={item.src}
                type="button"
                aria-label={'Показать фото ' + (position + 1)}
                aria-pressed={position === index}
                onClick={() => select(item.src)}
              >
                <Image
                  src={item.thumbnail ?? item.src}
                  width={100}
                  height={72}
                  fetchPriority="low"
                  alt={'Миниатюра — ' + (item.alt ?? 'фото ' + (position + 1))}
                  aria-hidden="true"
                  unoptimized
                />
              </button>
            ))}
          </div>
          {!expanded && (
            <span
              className={styles.count}
              aria-live="polite"
              aria-atomic="true"
            >
              {count}
            </span>
          )}
        </div>
      )}
      {expanded && (
        <dialog
          ref={dialog}
          className={styles.viewer}
          aria-label="Просмотр фотографий"
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <div className={styles.toolbar}>
            <span
              className={styles.viewerCount}
              aria-live="polite"
              aria-atomic="true"
            >
              {count}
            </span>
            {waiting && <span role="status">Загружаем фото…</span>}
            <button
              type="button"
              aria-pressed={zoomed}
              disabled={failed}
              onClick={() => setZoomed(!zoomed)}
            >
              {zoomed ? 'Уменьшить' : 'Увеличить'}
            </button>
            <button type="button" onClick={close}>
              Закрыть
            </button>
          </div>
          <div className={styles.viewerStage}>
            <div
              ref={viewport}
              className={styles.viewport}
              onTouchStart={startSwipe}
              onTouchEnd={endSwipe}
              onTouchCancel={() => {
                touch.current = null;
              }}
            >
              {failed ? (
                <div className={styles.failure}>
                  <p>Не удалось загрузить фото</p>
                  <button
                    type="button"
                    aria-label="Повторить загрузку фотографии"
                    onClick={retry}
                  >
                    Повторить загрузку
                  </button>
                </div>
              ) : (
                <Image
                  key={src}
                  className={zoomed ? styles.zoomed : styles.fullPhoto}
                  src={photo.src}
                  width={photo.width}
                  height={photo.height}
                  sizes="100vw"
                  unoptimized
                  onLoad={() => setLoadedSrc(src)}
                  onError={fail}
                  alt={
                    photo.alt ??
                    'Фото недвижимости ' + (index + 1) + ' из ' + photos.length
                  }
                />
              )}
            </div>
            {navigation}
          </div>
        </dialog>
      )}
    </section>
  );
}
