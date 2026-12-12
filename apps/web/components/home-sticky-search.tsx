'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import HomeSearchAutocomplete, {
  type HomeSearchChoice,
} from './home-search-autocomplete';
import styles from './home-sticky-search.module.css';

const overlay =
  '(min-width: 90rem) and (prefers-reduced-motion: no-preference)';

export default function HomeStickySearch({
  formId,
  query,
  onQueryChange,
  regionCode,
  allowComplex,
}: {
  formId: string;
  query: string;
  onQueryChange: (value: string, choice?: HomeSearchChoice) => void;
  regionCode?: string | undefined;
  allowComplex?: boolean | undefined;
}) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const submit = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const form = document.getElementById(formId);
    const mount = document.getElementById('home-sticky-search-target');
    const cover = document.querySelector<HTMLElement>(
      '[data-home-opening-cover]',
    );
    const hero = form?.closest<HTMLElement>('[data-home-parallax]');
    if (!form || !mount || typeof IntersectionObserver === 'undefined') return;

    const media = window.matchMedia(overlay);
    let observer: IntersectionObserver | undefined;
    function connect() {
      observer?.disconnect();
      const overlap = media.matches && cover && hero;
      const edge = overlap
        ? Math.max(
            0,
            Math.round(
              form!.getBoundingClientRect().bottom -
                hero.getBoundingClientRect().top,
            ),
          )
        : 0;
      observer = new IntersectionObserver(
        ([entry]) => {
          if (entry)
            setTarget(entry.boundingClientRect.bottom <= edge ? mount : null);
        },
        { rootMargin: `-${edge}px 0px 0px` },
      );
      observer.observe(overlap ? (cover.firstElementChild ?? cover) : form!);
    }

    connect();
    window.addEventListener('resize', connect);
    media.addEventListener('change', connect);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', connect);
      media.removeEventListener('change', connect);
    };
  }, [formId]);

  function submitWithEnter(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== 'Enter' ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(event.target instanceof HTMLInputElement)
    )
      return;
    const button = submit.current;
    if (!button?.form) return;
    event.preventDefault();
    button.form.requestSubmit(button);
  }

  return target
    ? createPortal(
        <div
          className={styles.bar}
          role="search"
          aria-label="Быстрый поиск недвижимости"
          onKeyDown={submitWithEnter}
        >
          <HomeSearchAutocomplete
            value={query}
            onChange={onQueryChange}
            regionCode={regionCode}
            allowComplex={allowComplex}
          />
          <button
            ref={submit}
            type="submit"
            form={formId}
            className={styles.submit}
          >
            Найти
          </button>
          <button
            type="submit"
            form={formId}
            name="filters"
            value="1"
            className={styles.filters}
          >
            Фильтры
          </button>
        </div>,
        target,
      )
    : null;
}
