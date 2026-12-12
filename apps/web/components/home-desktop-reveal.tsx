'use client';

import { useEffect } from 'react';
import './home-desktop-reveal.css';

const desktopMotion =
  '(min-width: 90rem) and (prefers-reduced-motion: no-preference)';
const entering = 'data-home-desktop-entering';
const revealBlocks = [
  '[data-home-desktop-reveal]',
  '[aria-labelledby="home-showcase-heading"]',
  '[aria-labelledby="home-preview-heading"]',
  '[aria-labelledby="home-developments-heading"]',
  '[aria-labelledby="home-guides-heading"]',
  '[aria-labelledby="home-journal-heading"]',
  '[aria-labelledby="home-professionals-heading"]',
  '[aria-labelledby="home-quick-search-heading"]',
  '[aria-labelledby="home-geography-title"]',
  'div:has(> section[aria-labelledby="home-holiday-offer"])',
].join(',');

function observeSections(main: HTMLElement) {
  const observed = new WeakSet<Element>();
  const animated = new Set<Element>();
  let active = true;
  const intersections = new IntersectionObserver(
    (entries) => {
      if (!active) return;
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        intersections.unobserve(target);
        if (target.matches(':focus-within')) continue;
        animated.add(target);
        target.setAttribute(entering, '');
      }
    },
    { rootMargin: '0px 0px 24px' },
  );

  function observeSectionsBelowViewport() {
    for (const block of main.children) {
      if (observed.has(block) || !block.matches(revealBlocks)) continue;
      observed.add(block);
      if (block.getBoundingClientRect().top > window.innerHeight + 24)
        intersections.observe(block);
    }
  }

  function finishOnFocus(event: FocusEvent) {
    if (!(event.target instanceof Element)) return;
    event.target.closest(`[${entering}]`)?.removeAttribute(entering);
  }

  // Seasonal content may stream into the page after the first render.
  const mutations = new MutationObserver(observeSectionsBelowViewport);
  mutations.observe(main, { childList: true });
  main.addEventListener('focusin', finishOnFocus);
  observeSectionsBelowViewport();
  return () => {
    active = false;
    mutations.disconnect();
    intersections.disconnect();
    main.removeEventListener('focusin', finishOnFocus);
    for (const block of animated) block.removeAttribute(entering);
  };
}

export default function HomeDesktopReveal() {
  useEffect(() => {
    const main = document.querySelector<HTMLElement>('main.home-page');
    if (!main || typeof IntersectionObserver !== 'function') return;
    const media = window.matchMedia(desktopMotion);
    let stop: (() => void) | undefined;
    const syncPreference = () => {
      stop?.();
      stop = media.matches ? observeSections(main) : undefined;
    };
    syncPreference();
    media.addEventListener('change', syncPreference);
    return () => {
      media.removeEventListener('change', syncPreference);
      stop?.();
    };
  }, []);
  return null;
}
