'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useSearchParams } from 'next/navigation';
import { recordFirstVisit } from '../lib/first-visit';
import {
  entrySource,
  goalEvent,
  portalOrigin,
  safeCampaign,
  statisticsDeployment,
  statisticsFramePath,
  statisticsGoals,
  statisticsPage,
} from '../lib/metrika';

type Choice = 'yes' | 'no';
const preference = 'raui_visitor_statistics_v3';
let inMemory: Choice | null = null;
function readChoice() {
  if (inMemory !== null) return inMemory;
  try {
    const value = localStorage.getItem(preference);
    if (value === 'yes' || value === 'no') return value;
    return localStorage.getItem('raui_visitor_statistics_v2') === 'no' ||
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

function PageViews({ path, page }: { path: string; page: string }) {
  const container = useRef<HTMLDivElement>(null);
  const port = useRef<MessagePort | null>(null);
  const previous = useRef('');
  useEffect(() => {
    const element = document.createElement('iframe');
    element.sandbox.add('allow-scripts');
    element.title = 'Статистика посещений';
    element.referrerPolicy = 'no-referrer';
    const channel = new MessageChannel();
    port.current = channel.port1;
    function connect() {
      if (readChoice() === 'yes') {
        // A sandboxed frame has an opaque origin. Only the frame gets this port.
        element.contentWindow?.postMessage('raui-statistics', '*', [
          channel.port2,
        ]);
      }
    }
    function goal(event: Event) {
      const value = (event as CustomEvent).detail;
      if (readChoice() === 'yes' && statisticsGoals.includes(value)) {
        channel.port1.postMessage({ goal: value });
      }
    }
    element.addEventListener('load', connect, { once: true });
    window.addEventListener(goalEvent, goal);
    element.src = statisticsFramePath;
    container.current!.appendChild(element);
    return () => {
      element.removeEventListener('load', connect);
      window.removeEventListener(goalEvent, goal);
      element.remove();
      channel.port1.close();
      channel.port2.close();
      port.current = null;
      previous.current = '';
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
    port.current?.postMessage({ url, referer, source });
    previous.current = portalOrigin + page;
  }, [path, page]);
  return <div ref={container} hidden />;
}

export default function VisitorStatistics() {
  const path = usePathname();
  const query = useSearchParams();
  const choice = useSyncExternalStore(subscribe, readChoice, serverChoice);
  const officialSite = useSyncExternalStore(
    subscribe,
    officialOrigin,
    serverOrigin,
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
        Разрешить РАУИ учитывать первое посещение этого браузера, а Яндекс
        Метрике — источник перехода, открытые разделы и действия на портале?{' '}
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
  const headerSlot = choice
    ? null
    : document.getElementById('visitor-statistics-choice-slot');
  return (
    <>
      {choice === 'yes' && page && <PageViews path={path} page={page} />}
      {choice && !editing ? (
        <button
          type="button"
          className="visitor-statistics-link"
          onClick={() => setEditing(true)}
        >
          Настройки статистики
        </button>
      ) : headerSlot ? (
        createPortal(choicePanel, headerSlot)
      ) : (
        choicePanel
      )}
    </>
  );
}
