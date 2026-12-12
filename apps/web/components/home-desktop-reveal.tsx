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
  '[data-home-opening-cover] .home-preview article',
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
    for (const block of main.querySelectorAll(revealBlocks)) {
      if (observed.has(block)) continue;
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
  const feed = main.querySelector('[data-home-opening-cover]');
  if (feed) mutations.observe(feed, { childList: true, subtree: true });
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

function moveBackdrop(main: HTMLElement) {
  const hero = main.querySelector<HTMLElement>('[data-home-parallax]');
  const opening = hero?.parentElement;
  if (!hero || !opening) return () => undefined;
  let origin = 0;
  let previous = -1;
  let frame = 0;

  function draw() {
    frame = 0;
    const distance = Math.min(
      96,
      Math.max(0, Math.round((window.scrollY - origin) * 0.18)),
    );
    if (distance === previous) return;
    previous = distance;
    hero!.style.setProperty('--home-parallax-y', `${distance}px`);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function measure() {
    origin = opening!.getBoundingClientRect().top + window.scrollY;
    schedule();
  }

  measure();
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  return () => {
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', measure);
    cancelAnimationFrame(frame);
    hero.style.removeProperty('--home-parallax-y');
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
      if (!media.matches) {
        stop = undefined;
        return;
      }
      const stopReveal = observeSections(main);
      const stopParallax = moveBackdrop(main);
      stop = () => {
        stopReveal();
        stopParallax();
      };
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
