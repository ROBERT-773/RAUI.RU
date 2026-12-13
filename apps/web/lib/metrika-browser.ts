import { metrikaOrigin } from './metrika';

type Command = (id: number, method: string, ...args: unknown[]) => void;
type Tag = Command & { a?: Parameters<Command>[]; l?: number };
let sdk: Promise<Command> | undefined;

function loadTag(nonce: string, consented: () => boolean): Promise<Command> {
  const page = window as Window & { ym?: Tag };
  if (sdk) return sdk;

  if (!page.ym) {
    const bootstrap: Tag = (...args) => {
      (bootstrap.a ??= []).push(args);
    };
    bootstrap.l = Date.now();
    page.ym = bootstrap;
  }

  sdk = new Promise((resolve, reject) => {
    function attempt(retries: number) {
      if (!consented()) {
        reject(new Error('Metrika consent withdrawn'));
        return;
      }
      const tag = document.createElement('script');
      tag.async = true;
      tag.nonce = nonce;
      tag.referrerPolicy = 'no-referrer';
      tag.src = metrikaOrigin + '/metrika/tag.js';
      tag.onload = () => {
        if (page.ym) resolve(page.ym);
        else reject(new Error('Metrika initialization unavailable'));
      };
      tag.onerror = () => {
        tag.remove();
        if (retries < 2)
          window.setTimeout(() => attempt(retries + 1), (retries + 1) * 1000);
        else reject(new Error('Metrika script unavailable'));
      };
      document.head.appendChild(tag);
    }
    attempt(0);
  });
  return sdk;
}

export function startMetrika(
  id: number,
  nonce: string,
  recordSession: boolean,
  consented: () => boolean,
) {
  let stopped = false;
  let tag: Command | undefined;
  const pending: [string, ...unknown[]][] = [];

  void loadTag(nonce, consented)
    .then((command) => {
      if (stopped || !consented()) return;
      command(id, 'init', {
        defer: true,
        clickmap: false,
        trackLinks: false,
        accurateTrackBounce: false,
        ecommerce: false,
        ...(recordSession ? { webvisor: true } : { webvisor: false }),
        sendTitle: false,
        trackHash: false,
        disableYtm: true,
      });
      tag = command;
      for (const [method, ...args] of pending) tag(id, method, ...args);
      pending.length = 0;
    })
    .catch(() => {
      sdk = undefined;
      pending.length = 0;
    });

  return {
    send(method: 'hit' | 'reachGoal', ...args: unknown[]) {
      if (stopped || !consented()) return;
      if (tag) tag(id, method, ...args);
      else if (pending.length < 50) pending.push([method, ...args]);
    },
    stop() {
      stopped = true;
      pending.length = 0;
      tag?.(id, 'destruct');
    },
  };
}
