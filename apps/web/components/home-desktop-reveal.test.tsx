import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import HomeDesktopReveal from './home-desktop-reveal';

function prepareMotion(matches: boolean) {
  const media = Object.assign(new EventTarget(), { matches });
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => media),
  );
  const observe = vi.fn();
  const unobserve = vi.fn();
  const disconnect = vi.fn();
  let reportIntersection: IntersectionObserverCallback | undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = observe;
      unobserve = unobserve;
      disconnect = disconnect;
      constructor(callback: IntersectionObserverCallback) {
        reportIntersection = callback;
      }
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset.top ?? 0), 1200, 100);
    },
  );
  return {
    media,
    observe,
    unobserve,
    disconnect,
    enter: (target: Element) =>
      reportIntersection?.(
        [{ target, isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
  };
}

function home() {
  return (
    <main className="home-page">
      <HomeDesktopReveal />
      <section aria-label="Первый экран" data-home-desktop-reveal />
      <section
        aria-label="Ниже первого экрана"
        data-top={window.innerHeight + 100}
        data-home-desktop-reveal
      >
        <button>Далее</button>
        <section aria-label="Вложенный блок" data-home-desktop-reveal />
      </section>
    </main>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('only an opted-in top-level block entering from below gains motion', () => {
  const motion = prepareMotion(true);
  const view = render(home());
  const block = screen.getByRole('region', { name: 'Ниже первого экрана' });
  expect(motion.observe).toHaveBeenCalledExactlyOnceWith(block);
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(false);
  motion.enter(block);
  expect(motion.unobserve).toHaveBeenCalledExactlyOnceWith(block);
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(true);
  screen.getByRole('button', { name: 'Далее' }).focus();
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(false);
  view.unmount();
  expect(motion.disconnect).toHaveBeenCalledOnce();
  motion.enter(block);
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(false);
});

test('an inactive breakpoint or reduced-motion preference leaves content untouched', () => {
  const motion = prepareMotion(false);
  render(home());
  const block = screen.getByRole('region', { name: 'Ниже первого экрана' });
  expect(motion.observe).not.toHaveBeenCalled();
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(false);
  motion.media.matches = true;
  motion.media.dispatchEvent(new Event('change'));
  motion.enter(block);
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(true);
  motion.media.matches = false;
  motion.media.dispatchEvent(new Event('change'));
  expect(motion.disconnect).toHaveBeenCalledOnce();
  expect(block.hasAttribute('data-home-desktop-entering')).toBe(false);
});
