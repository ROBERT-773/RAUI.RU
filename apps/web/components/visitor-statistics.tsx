'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { recordFirstVisit } from '../lib/first-visit';
import { googleStatisticsFramePath } from '../lib/ga4';
import {
  entrySource,
  goalEvent,
  portalOrigin,
  publicStatisticsPage,
  safeCampaign,
  statisticsDeployment,
  statisticsFramePath,
  statisticsGoals,
  statisticsPage,
} from '../lib/metrika';

type Choice = 'yes' | 'no';
const preference = 'raui_visitor_statistics_v3';
const googlePreference = 'raui_google_statistics_v1';
type Preference = typeof preference | typeof googlePreference;
const inMemory: Partial<Record<Preference, Choice>> = {};

function readPreference(key: Preference) {
  if (inMemory[key]) return inMemory[key];
  try {
    const value = localStorage.getItem(key);
    return value === 'yes' || value === 'no' ? value : null;
  } catch {
    return null;
  }
}

function readChoice() {
  const choice = readPreference(preference);
  if (choice) return choice;
  try {
    return localStorage.getItem('raui_visitor_statistics_v2') === 'no' ||
      localStorage.getItem('raui_visitor_statistics') === 'no'
      ? 'no'
      : null;
  } catch {
    return null;
  }
}
const readGoogleChoice = () => readPreference(googlePreference);

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(preference, notify);
  window.addEventListener(googlePreference, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(preference, notify);
    window.removeEventListener(googlePreference, notify);
  };
}
function choose(key: Preference, value: Choice) {
  try {
    localStorage.setItem(key, value);
    delete inMemory[key];
  } catch {
    inMemory[key] = value;
  }
  window.dispatchEvent(new Event(key));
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

function GooglePageViews({ path, page }: { path: string; page: string }) {
  const container = useRef<HTMLDivElement>(null);
  const port = useRef<MessagePort | null>(null);

  useEffect(() => {
    const element = document.createElement('iframe');
    element.sandbox.add('allow-scripts');
    element.title = 'Google Analytics';
    element.referrerPolicy = 'no-referrer';
    const channel = new MessageChannel();
    port.current = channel.port1;

    function connect() {
      if (readGoogleChoice() === 'yes') {
        element.contentWindow?.postMessage('raui-google-statistics', '*', [
          channel.port2,
        ]);
      }
    }

    element.addEventListener('load', connect, { once: true });
    element.src = googleStatisticsFramePath;
    container.current!.appendChild(element);
    return () => {
      element.removeEventListener('load', connect);
      element.remove();
      channel.port1.close();
      channel.port2.close();
      port.current = null;
    };
  }, []);

  useEffect(() => {
    if (readGoogleChoice() === 'yes') port.current?.postMessage(page);
  }, [path, page]);

  return <div ref={container} hidden />;
}

export default function VisitorStatistics({
  googleEnabled = false,
}: {
  googleEnabled?: boolean;
}) {
  const path = usePathname();
  const query = useSearchParams();
  const choice = useSyncExternalStore(subscribe, readChoice, serverChoice);
  const googleChoice = useSyncExternalStore(
    subscribe,
    readGoogleChoice,
    serverChoice,
  );
  const officialSite = useSyncExternalStore(
    subscribe,
    officialOrigin,
    serverOrigin,
  );
  const [editing, setEditing] = useState(false);
  const page = statisticsPage(path, query);
  const googlePage = googleEnabled ? publicStatisticsPage(path) : null;
  if (!officialSite || (!page && path !== '/privacy')) return null;
  const pending = !choice || (googleEnabled && !googleChoice);
  function save(key: Preference, value: Choice) {
    choose(key, value);
    setEditing(false);
  }
  const settings = (
    <button
      type="button"
      className="visitor-statistics-link"
      onClick={() => setEditing(true)}
    >
      Настройки статистики
    </button>
  );
  return (
    <>
      {choice === 'yes' && page && <PageViews path={path} page={page} />}
      {googleChoice === 'yes' && googlePage && (
        <GooglePageViews path={path} page={googlePage} />
      )}
      {!pending && !editing && settings}
      {(pending || editing) && (
        <section
          className="visitor-statistics-choice"
          aria-label="Статистика посещений"
        >
          {(!choice || editing) && (
            <>
              <p>
                Разрешить РАУИ учитывать первое посещение этого браузера, а
                Яндекс Метрике — источник перехода, открытые разделы и действия
                на портале? <a href="/privacy#statistics">Подробнее</a>
              </p>
              <div>
                <button type="button" onClick={() => save(preference, 'yes')}>
                  Разрешить
                </button>
                <button type="button" onClick={() => save(preference, 'no')}>
                  Отказаться
                </button>
              </div>
            </>
          )}
          {googleEnabled && (!googleChoice || editing) && (
            <>
              <p>
                Разрешить Google Analytics учитывать просмотры открытых
                разделов? <a href="/privacy#google-statistics">Подробнее</a>
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => save(googlePreference, 'yes')}
                >
                  Включить Google Analytics
                </button>
                <button
                  type="button"
                  onClick={() => save(googlePreference, 'no')}
                >
                  Не включать Google Analytics
                </button>
              </div>
            </>
          )}
          {pending && !editing && (choice || googleChoice) && (
            <div className="visitor-statistics-preferences">{settings}</div>
          )}
        </section>
      )}
    </>
  );
}
