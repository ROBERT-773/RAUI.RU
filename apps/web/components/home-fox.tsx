'use client';

import { useEffect, useState } from 'react';
import { prismEnabled, resetPrismSession } from '../lib/prism-metrics';

type Props = { signedIn: boolean; formId: string };
type Widget = typeof import('./fox-widget').default;

// Only the homepage imports this entry. No widget bundle or account lookup
// during the initial render, and no global launcher on service routes.
export default function HomeFox(props: Props) {
  const [widget, setWidget] = useState<Widget | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let frame = 0,
      idle = 0,
      timer = 0;
    let poll = 0;
    let active = false;
    let permitted = false;
    let controller: AbortController | undefined;
    function load() {
      if (cancelled || active || document.visibilityState === 'hidden') return;
      active = true;
      controller = new AbortController();
      const request = controller;
      const deadline = window.setTimeout(() => request.abort(), 6000);
      void prismEnabled(request.signal)
        .catch(() => false)
        .then((enabled) => {
          if (cancelled) return;
          permitted = enabled;
          if (!enabled) {
            resetPrismSession();
            setWidget(null);
            return;
          }
          show();
        })
        .finally(() => {
          window.clearTimeout(deadline);
          active = false;
        });
    }
    function start() {
      if (cancelled) return;
      load();
      poll = window.setInterval(load, 30000);
      document.addEventListener('visibilitychange', load);
      window.addEventListener('pageshow', load);
    }
    function show() {
      import('./fox-widget').then(
        ({ default: Fox }) => {
          if (!cancelled && permitted) setWidget(() => Fox);
        },
        () => {
          if (!cancelled && permitted) setWidget('failed');
        },
      );
    }
    function schedule() {
      frame = requestAnimationFrame(() => {
        if (window.requestIdleCallback)
          idle = window.requestIdleCallback(start, { timeout: 2000 });
        else timer = window.setTimeout(start, 120);
      });
    }
    if (document.readyState === 'complete') schedule();
    else window.addEventListener('load', schedule, { once: true });
    return () => {
      cancelled = true;
      controller?.abort();
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('pageshow', load);
      window.removeEventListener('load', schedule);
      cancelAnimationFrame(frame);
      if (idle) window.cancelIdleCallback(idle);
      clearTimeout(timer);
    };
  }, [attempt]);

  if (widget === 'failed')
    return (
      <div role="status">
        Не удалось загрузить помощь.{' '}
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          Повторить
        </button>{' '}
        <a href="/support?write=1">Написать в поддержку</a>
      </div>
    );
  const Chat = widget;
  return Chat ? (
    <Chat key={props.signedIn ? 'member' : 'guest'} {...props} />
  ) : null;
}
