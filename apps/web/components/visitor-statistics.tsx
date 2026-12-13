'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useSearchParams } from 'next/navigation';
import { analyticsEvent, readAnalyticsInteraction } from '../lib/analytics';
import { recordFirstVisit } from '../lib/first-visit';
import { startMetrika } from '../lib/metrika-browser';
import {
  entrySource,
  goalEvent,
  portalOrigin,
  safeCampaign,
  statisticsDeployment,
  statisticsFramePath,
  statisticsGoals,
  statisticsPage,
  webvisorPage,
} from '../lib/metrika';

type Choice = 'yes' | 'no';
const preference = 'raui_visitor_statistics_v5';
let inMemory: Choice | null = null;
function readChoice() {
  if (inMemory !== null) return inMemory;
  try {
    const value = localStorage.getItem(preference);
    if (value === 'yes' || value === 'no') return value;
    return localStorage.getItem('raui_visitor_statistics_v4') === 'no' ||
      localStorage.getItem('raui_visitor_statistics_v3') === 'no' ||
      localStorage.getItem('raui_visitor_statistics_v2') === 'no' ||
      localStorage.getItem('raui_visitor_statistics') === 'no'
      ? 'no'
      : null;
  } catch {
    return inMemory;
  }
}
function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(preference, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(preference, notify);
  };
}
function choose(value: Choice) {
  try {
    localStorage.setItem(preference, value);
    inMemory = null;
  } catch {
    inMemory = value;
  }
  window.dispatchEvent(new Event(preference));
}
const serverChoice = () => null;
const officialOrigin = () =>
  statisticsDeployment('production', window.location.origin);
const serverOrigin = () => false;

const analyticsConsent = () => readChoice() === 'yes' && officialOrigin();

export function useAnalyticsConsent() {
  return useSyncExternalStore(subscribe, analyticsConsent, serverOrigin);
}

const registrationVisible = () =>
  Boolean(document.querySelector('[data-webvisor-registration="true"]'));
const subscribeNever = () => () => {};
function subscribeStatisticsTargets(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-webvisor-registration', 'open'],
  });
  return () => observer.disconnect();
}

const statisticsDialogSlot = () =>
  [
    ...document.querySelectorAll(
      'dialog[open] .visitor-statistics-dialog-slot',
    ),
  ].at(-1) ?? null;

function PageViews({
  path,
  page,
  counterId,
  nonce,
  otherProviders,
  recordSession,
}: {
  path: string;
  page: string;
  counterId: number;
  nonce: string;
  otherProviders: boolean;
  recordSession: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const port = useRef<MessagePort | null>(null);
  const metrika = useRef<ReturnType<typeof startMetrika> | null>(null);
  const previous = useRef('');
  useLayoutEffect(() => {
    const counter = startMetrika(
      counterId,
      nonce,
      recordSession,
      analyticsConsent,
    );
    metrika.current = counter;
    return () => {
      counter.stop();
      metrika.current = null;
    };
  }, [counterId, nonce, recordSession]);
  useLayoutEffect(() => {
    if (!otherProviders || !container.current) return;
    const element = document.createElement('iframe');
    element.sandbox.add('allow-scripts');
    element.title = 'Статистика посещений';
    element.referrerPolicy = 'no-referrer';
    const channel = new MessageChannel();
    port.current = channel.port1;
    function connect() {
      if (analyticsConsent()) {
        element.contentWindow?.postMessage('raui-statistics', '*', [
          channel.port2,
        ]);
      }
    }
    element.addEventListener('load', connect, { once: true });
    element.src = statisticsFramePath;
    container.current.appendChild(element);
    return () => {
      element.removeEventListener('load', connect);
      element.remove();
      channel.port1.close();
      channel.port2.close();
      port.current = null;
    };
  }, [otherProviders]);
  useLayoutEffect(() => {
    function goal(event: Event) {
      const value = (event as CustomEvent).detail;
      if (!analyticsConsent() || !statisticsGoals.includes(value)) return;
      metrika.current?.send('reachGoal', value);
      port.current?.postMessage({ goal: value });
    }
    function interaction(event: Event) {
      if (!analyticsConsent()) return;
      const interaction = readAnalyticsInteraction(
        (event as CustomEvent).detail,
      );
      if (!interaction) return;
      if (!interaction.ga) {
        metrika.current?.send(
          'reachGoal',
          interaction.action,
          ...(interaction.listingId
            ? [{ listing_id: interaction.listingId }]
            : []),
        );
      }
      port.current?.postMessage({ interaction });
    }
    window.addEventListener(analyticsEvent, interaction);
    window.addEventListener(goalEvent, goal);
    return () => {
      window.removeEventListener(goalEvent, goal);
      window.removeEventListener(analyticsEvent, interaction);
    };
  }, []);
  useEffect(() => {
    if (readChoice() !== 'yes') return;
    void recordFirstVisit(() => readChoice() === 'yes');
    let referer = previous.current;
    let url = portalOrigin + page;
    let source: string | undefined;
    if (!referer) {
      const entry = entrySource(document.referrer);
      referer = entry.referer;
      source = entry.source;
      const landing =
        performance.getEntriesByType?.('navigation')[0]?.name ||
        window.location.href;
      const campaign = safeCampaign(new URL(landing).searchParams);
      if (campaign) url += '?' + campaign;
    }
    metrika.current?.send('hit', url, {
      referer,
      title: '',
      ...(source ? { params: { entry_source: source } } : {}),
    });
    port.current?.postMessage({ url, referer, source });
    previous.current = portalOrigin + page;
  }, [path, page, recordSession]);
  return <div ref={container} hidden />;
}

export default function VisitorStatistics({
  providers,
  counterId,
  nonce,
  otherProviders,
}: {
  providers: string;
  counterId: number;
  nonce: string;
  otherProviders: boolean;
}) {
  const path = usePathname();
  const query = useSearchParams();
  const choice = useSyncExternalStore(subscribe, readChoice, serverChoice);
  const officialSite = useSyncExternalStore(
    subscribe,
    officialOrigin,
    serverOrigin,
  );
  const registration = useSyncExternalStore(
    path === '/account' ? subscribeStatisticsTargets : subscribeNever,
    path === '/account' ? registrationVisible : serverOrigin,
    serverOrigin,
  );
  const dialogSlot = useSyncExternalStore(
    subscribeStatisticsTargets,
    statisticsDialogSlot,
    serverChoice,
  );
  const [editing, setEditing] = useState(false);
  const page = statisticsPage(path, query);
  if (!officialSite || (!page && path !== '/privacy')) return null;
  function save(value: Choice) {
    choose(value);
    setEditing(false);
  }
  const choicePanel = (
    <section
      className="visitor-statistics-choice"
      aria-label="Статистика посещений"
    >
      <p>
        Разрешить РАУИ учитывать первое посещение, а {providers} — источник
        перехода, открытые разделы и действия на портале? Яндекс Вебвизор также
        записывает действия на публичных страницах и в формах регистрации и
        подачи объявления. Значения полей скрываются.{' '}
        <a href="/privacy#statistics">Подробнее</a>
      </p>
      <div>
        <button type="button" onClick={() => save('yes')}>
          Разрешить
        </button>
        <button type="button" onClick={() => save('no')}>
          Отказаться
        </button>
      </div>
    </section>
  );
  const slot =
    dialogSlot ??
    (choice ? null : document.getElementById('visitor-statistics-choice-slot'));
  const controls =
    choice && !editing ? (
      <button
        type="button"
        className="visitor-statistics-link"
        onClick={() => setEditing(true)}
      >
        Настройки статистики
      </button>
    ) : (
      choicePanel
    );
  return (
    <>
      {choice === 'yes' && page && (
        <PageViews
          path={path}
          page={page}
          counterId={counterId}
          nonce={nonce}
          otherProviders={otherProviders}
          recordSession={
            (path !== '/account' || registration) &&
            webvisorPage(path, new URLSearchParams(query.toString()))
          }
        />
      )}
      {slot ? createPortal(controls, slot) : controls}
    </>
  );
}
