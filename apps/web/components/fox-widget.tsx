'use client';

import { createPortal } from 'react-dom';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  ChevronRight,
  Compass,
  HousePlus,
  Search,
  X,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';
import { api } from '../lib/client';
import { feedbackIdentityEvent } from '../lib/feedback-draft';
import { mayPublishForAgency } from '../lib/listing-permissions';
import { listingCreationPath } from '../lib/publish-intent';
import {
  isSensitiveQuestion,
  localFox,
  topicLabels,
  type FoxAnswer,
  type FoxRole,
  type FoxTopic,
} from '../lib/fox-answers';
import styles from './fox-widget.module.css';
import PrismRating from './prism-rating';
import { trackPrism, resetPrismSession } from '../lib/prism-metrics';
import { readChoice, subscribe } from '../lib/statistics-choice';

const seenKey = 'raui_fox_met';
type Visitor = { role: FoxRole; name?: string | undefined };
type Profile = {
  role: string;
  display_name?: string;
  registration_approval_state: string;
};
type Turn = { id: number; question: string; answer: FoxAnswer };

// The six cut faces echo the RAUI mark. Each instance owns its SVG paint
// servers because the launcher and the dialog can be mounted together.
function Prism() {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  const faces = 'M2 93 59 3V40Z M2 93 59 46V69Z M2 93 59 75V109Z';
  return (
    <svg
      data-prism=""
      className={styles.prism}
      viewBox="0 0 124 112"
      width="40"
      height="40"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id + '-azure'} x1="0" x2="0.84" y1="0.28" y2="0.84">
          <stop stopColor="#0d4abc" />
          <stop offset=".37" stopColor="#179eff" />
          <stop offset=".68" stopColor="#00c9ff" />
          <stop offset="1" stopColor="#064dc6" />
        </linearGradient>
        <linearGradient id={id + '-blue'} x1="0" x2="1" y1="0.05" y2="0.78">
          <stop stopColor="#2839ba" />
          <stop offset=".42" stopColor="#0651d7" />
          <stop offset=".76" stopColor="#719fff" />
          <stop offset="1" stopColor="#1534a7" />
        </linearGradient>
        <linearGradient
          id={id + '-cut'}
          gradientUnits="userSpaceOnUse"
          x1="44"
          x2="58"
          y1="98"
          y2="36"
        >
          <stop stopColor="#12238c" />
          <stop offset=".28" stopColor="#004dcc" />
          <stop offset=".54" stopColor="#2698fa" />
          <stop offset=".87" stopColor="#167cf8" />
          <stop offset="1" stopColor="#42caff" />
        </linearGradient>
        <linearGradient id={id + '-edge'} x1="0" x2="1" y1="0.65" y2="0.2">
          <stop stopColor="#bdf7ff" />
          <stop offset=".43" stopColor="#53c2ff" />
          <stop offset=".72" stopColor="#b9e8ff" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id={id + '-shine'}>
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".58" stopColor="white" stopOpacity=".78" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <clipPath id={id + '-outline'}>
          <path d={faces} />
          <path d={faces} transform="translate(124) scale(-1 1)" />
        </clipPath>
      </defs>
      {['azure', 'blue'].map((side, i) => (
        <g key={side} transform={i ? 'translate(124) scale(-1 1)' : undefined}>
          <path
            d={faces}
            fill={paint(side)}
            stroke={i ? '#2955cb' : '#0376d2'}
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
          <path
            d="M2 93 59 3 51 24 48 32Z M2 93 59 46 52 59Z M2 93 59 75 38 88Z"
            fill="#051c81"
            opacity=".55"
          />
          <path
            d="M2 93 54 37 59 40Z M2 93 54 64 59 69Z M2 93 55 96 59 109Z"
            fill={paint('cut')}
          />
          <path
            d="M2 93 54 37 59 3 59 40 54 39Z M2 93 54 64 59 46V69L54 66Z M2 93 51 98 59 109Z"
            fill={paint('edge')}
            opacity={i ? '.46' : '.74'}
          />
          <path
            d="M59 3 54 37 59 40Z M59 46 54 64 59 69Z M59 75 53 89 59 109Z"
            fill="#08188a"
            opacity=".72"
          />
          <path
            d="M59 3 42 39 52 34Z M2 93 26 81 53 53Z M59 75 36 85 53 89Z"
            fill="#dbfbff"
            opacity={i ? '.28' : '.4'}
          />
          <path
            d="M4 91 54 37 58 8 M3 93 55 65 58 50 M3 93 52 98 58 107"
            fill="none"
            stroke={paint('edge')}
            strokeWidth="1.25"
          />
        </g>
      ))}
      <g clipPath={paint('outline')}>
        <path
          data-prism-shine=""
          className={styles.glint}
          d="M0 0H44L6 112H-38Z"
          fill={paint('shine')}
        />
      </g>
    </svg>
  );
}

const firstChoices = [
  ['search', Search],
  ['publish', HousePlus],
] as const;

// Keep the 44px geography row intact. Only use the header's spare space
// when the first viewport cannot fit the launcher above the mobile tabs.
function headerTarget() {
  const row = document.querySelector<HTMLElement>('[data-home-actions]');
  const mobile = document.querySelector<HTMLElement>(
    'nav[aria-label="Нижняя навигация"]',
  );
  if (!row || !mobile?.offsetHeight) return null;
  const { top, width } = row.getBoundingClientRect();
  const free = width - (row.querySelector('a')?.offsetWidth ?? 0);
  const cramped =
    free < 163 ||
    top + window.scrollY + 44 > mobile.getBoundingClientRect().top;
  return cramped
    ? document.querySelector<HTMLElement>('.site-catalog-inner')
    : null;
}

function introduction({ role, name }: Visitor) {
  if (role === 'guest')
    return 'Здравствуйте! Я Призма, гид по РАУИ. Подскажу, где поиск, фильтры и форма подачи объявления.';
  const hello = name ? 'С возвращением, ' + name + '!' : 'Здравствуйте!';
  return (
    hello +
    (role === 'agent'
      ? ' Подскажу, где ваши объявления и список клиентов.'
      : ' Подскажу, где поиск, объявления и личный кабинет.')
  );
}

function AnswerAction({
  link,
  formId,
  close,
}: {
  link: NonNullable<FoxAnswer['link']>;
  formId: string;
  close: () => void;
}) {
  const content = (
    <>
      {link.label}
      <ArrowUpRight size={17} aria-hidden="true" />
    </>
  );
  if (link.href === '/search' || link.href === '/search?filters=1') {
    // Only the existing home search fields are successful form controls.
    return (
      <button
        type="submit"
        form={formId}
        name={link.href.includes('?') ? 'filters' : undefined}
        value="1"
        className={styles.action}
      >
        {content}
      </button>
    );
  }
  if (link.href === listingCreationPath) {
    return (
      <button
        type="button"
        className={styles.action}
        onClick={() => {
          const entry = document.querySelector<HTMLButtonElement>(
            'button.site-post-action',
          );
          close();
          if (entry) entry.click();
          else window.location.assign('/account?action=publish');
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <a
      className={styles.action}
      href={link.href}
      onClick={
        link.href === '/support?write=1'
          ? () => trackPrism('support')
          : undefined
      }
    >
      {content}
    </a>
  );
}

// Scroll only the conversation. When the keyboard leaves little room, show
// the answer first. On taller screens the browser clamps to the last action.
function showReply(box: HTMLDivElement, reply: HTMLParagraphElement | null) {
  if (!reply) {
    box.scrollTop = 0;
    return;
  }
  box.scrollTop +=
    reply.getBoundingClientRect().top - box.getBoundingClientRect().top - 4;
}

function Chat({ visitor, formId }: { visitor: Visitor; formId: string }) {
  const [greet, setGreet] = useState(() => {
    try {
      return localStorage.getItem(seenKey) !== '1';
    } catch {
      return true;
    }
  });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [farewell, setFarewell] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const lastReply = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const firstAction = useRef<HTMLDivElement>(null);
  const latest = turns.at(-1);
  const role = visitor.role;
  const clientsLink =
    !latest && role === 'agent'
      ? localFox.topic('clients', role).link
      : undefined;
  const [header, setHeader] = useState(headerTarget);
  const welcome = greet && !header;
  useEffect(() => {
    const row = document.querySelector('[data-home-actions]');
    function position() {
      if (
        document.querySelector('dialog[open]') ||
        document.activeElement?.matches('input,textarea')
      )
        return;
      setHeader(headerTarget());
    }
    const observer = new ResizeObserver(position);
    if (row?.parentElement) observer.observe(row.parentElement);
    const banner = document.getElementById('home-statistics-choice-slot');
    if (banner) observer.observe(banner);
    window.addEventListener('resize', position);
    document.addEventListener('focusout', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('focusout', position);
    };
  }, []);

  function met() {
    setGreet(false);
    try {
      localStorage.setItem(seenKey, '1');
    } catch {
      /* In-memory state still works. */
    }
  }
  function close() {
    if (dialog.current?.open) trackPrism('close');
    dialog.current?.close();
    opener.current?.focus({ preventScroll: true });
  }
  function open(pointer: boolean) {
    met();
    setFarewell(false);
    dialog.current?.showModal();
    trackPrism('open');
    // On touch, announce the heading without focusing the close control
    // or raising the keyboard. For Enter, keep native keyboard focus.
    if (pointer) heading.current?.focus({ preventScroll: true });
    if (scroll.current) showReply(scroll.current, lastReply.current);
  }
  function answer(question: string, reply: FoxAnswer) {
    setTurns((prev) => [
      ...prev.slice(-11),
      { question, answer: reply, id: (prev.at(-1)?.id ?? 0) + 1 },
    ]);
  }
  function choose(topic: FoxTopic) {
    trackPrism('quick', topic);
    answer(topicLabels[topic], localFox.topic(topic, role));
  }
  function send(event: FormEvent) {
    event.preventDefault();
    const q = draft.trim();
    if (!q) return;
    setDraft('');
    const reply = localFox.ask(q, role);
    trackPrism('question', reply.topic ?? 'unknown');
    answer(isSensitiveQuestion(q) ? '' : q, reply);
    if (dialog.current?.hasAttribute('data-keyboard')) {
      scroll.current?.focus({ preventScroll: true });
    } else {
      input.current?.focus({ preventScroll: true });
    }
  }
  useEffect(() => {
    if (!farewell) return;
    const timer = setTimeout(() => setFarewell(false), 3500);
    return () => clearTimeout(timer);
  }, [farewell]);
  useEffect(() => {
    const box = scroll.current;
    if (!box || !dialog.current?.open) return;
    showReply(box, lastReply.current);
    if (
      document.activeElement !== input.current &&
      document.activeElement !== box
    )
      firstAction.current
        ?.querySelector<HTMLElement>('button,a')
        ?.focus({ preventScroll: true });
  }, [latest]);
  useEffect(() => {
    const view = window.visualViewport;
    const panel = dialog.current;
    if (!view || !panel) return;
    function fit() {
      if (!panel || !view || !panel.open) return;
      // Keep space for the focused reply in landscape and at 200% text size.
      panel.toggleAttribute('data-compact', view.height < 550);
      panel.toggleAttribute(
        'data-keyboard',
        window.innerHeight - view.height - view.offsetTop > 80,
      );
      panel.style.setProperty('--fox-height', view.height + 'px');
      panel.style.setProperty(
        '--fox-bottom',
        Math.max(0, window.innerHeight - view.height - view.offsetTop) + 'px',
      );
      const box = scroll.current;
      if (
        box &&
        (document.activeElement === input.current ||
          document.activeElement === box)
      )
        showReply(box, lastReply.current);
    }
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    panel.addEventListener('toggle', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      panel.removeEventListener('toggle', fit);
    };
  }, []);
  const widget = (
    <div
      data-fox=""
      data-in-header={header ? '' : undefined}
      className={styles.root + ' ym-hide-content ym-disable-keys'}
    >
      <div
        className={styles.badge}
        data-fox-greeting={welcome ? '' : undefined}
      >
        <button
          type="button"
          ref={opener}
          className={styles.open}
          data-fox-open=""
          aria-label={
            welcome
              ? 'Привет! Подсказать? Открыть чат с Призмой'
              : farewell
                ? 'Удачи! Открыть чат с Призмой'
                : 'Помощь — открыть чат с Призмой'
          }
          aria-haspopup="dialog"
          onClick={(event) => open(event.detail > 0)}
        >
          <Prism />
          {welcome ? (
            <span>
              <strong>Привет!</strong>
              <span className={styles.sub}>Подсказать?</span>
            </span>
          ) : (
            <span aria-live="polite">{farewell ? 'Удачи!' : 'Помощь'}</span>
          )}
        </button>
        {welcome && (
          <button
            type="button"
            className={styles.dismiss}
            aria-label="Свернуть приветствие Призмы"
            onClick={() => {
              met();
              opener.current?.focus({ preventScroll: true });
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <dialog
        data-fox-chat=""
        ref={dialog}
        className={styles.dialog}
        aria-label="Чат с Призмой"
        role="dialog"
        aria-describedby={latest ? undefined : 'fox-intro'}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className={styles.shell}>
          <div className={styles.header}>
            <Prism key={latest?.id ?? 0} />
            <div ref={heading} tabIndex={-1}>
              <strong>Призма</strong>
              <span>Гид по РАУИ</span>
            </div>
            {latest && (
              <button
                type="button"
                className={styles.icon}
                onClick={() => {
                  setTurns([]);
                  setDraft('');
                }}
                aria-label="Вернуться к началу чата"
                title="К началу"
              >
                <RotateCcw size={19} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={styles.icon}
              onClick={(event) => {
                if (event.detail > 0) event.currentTarget.blur();
                close();
              }}
              aria-label="Закрыть чат"
              title="Закрыть"
            >
              <X size={22} aria-hidden="true" />
            </button>
          </div>
          <div
            className={styles.thread}
            ref={scroll}
            role="region"
            aria-label="Переписка"
            tabIndex={0}
          >
            <div
              role="log"
              aria-live="polite"
              aria-label="Сообщения"
              aria-relevant="additions"
              className={styles.log}
            >
              <p id="fox-intro" className={styles.reply}>
                {introduction(visitor)}
                {clientsLink && (
                  <a className={styles.clientsLink} href={clientsLink.href}>
                    {clientsLink.label}
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </a>
                )}
              </p>
              {turns.map((turn) => (
                <div key={turn.id} className={styles.turn}>
                  {turn.question && (
                    <p className={styles.question}>{turn.question}</p>
                  )}
                  <p
                    ref={turn === latest ? lastReply : undefined}
                    className={styles.reply}
                  >
                    {turn.answer.text}
                  </p>
                  <PrismRating topic={turn.answer.topic ?? 'unknown'} />
                </div>
              ))}
            </div>
            <div className={styles.options} ref={firstAction}>
              {latest ? (
                <>
                  {latest.answer.link && (
                    <AnswerAction
                      formId={formId}
                      link={latest.answer.link}
                      close={close}
                    />
                  )}
                  {latest.answer.choices?.map((topic) => (
                    <button
                      type="button"
                      key={topic}
                      onClick={() => choose(topic)}
                    >
                      {topicLabels[topic]}
                      <ChevronRight aria-hidden="true" size={17} />
                    </button>
                  ))}
                </>
              ) : (
                <>
                  {firstChoices.map(([topic, Icon]) => (
                    <button
                      type="button"
                      key={topic}
                      onClick={() => choose(topic)}
                    >
                      <Icon size={19} aria-hidden="true" />
                      {topicLabels[topic]}
                      <ChevronRight aria-hidden="true" size={17} />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      trackPrism('quick', 'browse');
                      setFarewell(true);
                      close();
                    }}
                  >
                    <Compass size={19} aria-hidden="true" />
                    Просто осмотреться
                    <ChevronRight aria-hidden="true" size={17} />
                  </button>
                </>
              )}
            </div>
          </div>
          <form onSubmit={send} autoComplete="off" className={styles.footer}>
            <div className={styles.composer}>
              <input
                ref={input}
                aria-label="Вопрос Призме о разделах РАУИ"
                aria-describedby="fox-warning"
                placeholder="Что найти на сайте?"
                maxLength={320}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                enterKeyHint="send"
                value={draft}
                onChange={(event) => setDraft(event.currentTarget.value)}
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Отправить вопрос"
              >
                <ArrowUp size={21} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>
            <small id="fox-warning">Не вводите пароли и коды</small>
          </form>
        </div>
      </dialog>
    </div>
  );
  return header ? createPortal(widget, header) : widget;
}

export default function FoxWidget({
  signedIn,
  formId,
}: {
  signedIn: boolean;
  formId: string;
}) {
  const [revision, setRevision] = useState(0);
  const [visitor, setVisitor] = useState<Visitor | null>(
    signedIn ? null : { role: 'guest' },
  );
  useEffect(() => {
    let generation = 0;
    function refresh() {
      const current = ++generation;
      setRevision((n) => n + 1);
      setVisitor(null);
      api<Profile>('v1/auth/me').then(
        (profile) => {
          if (current !== generation) return;
          const name = profile.display_name?.trim().split(/\s+/)[0];
          setVisitor({
            role:
              mayPublishForAgency(profile.role) &&
              profile.registration_approval_state === 'approved'
                ? 'agent'
                : 'user',
            name:
              name && /^[А-ЯЁA-Z][а-яёa-z-]{1,28}$/u.test(name)
                ? name
                : undefined,
          });
        },
        () => {
          if (current === generation) setVisitor({ role: 'guest' });
        },
      );
    }
    if (signedIn) refresh();

    // With blocked storage, a logout in another tab cannot send a storage event.
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      try {
        localStorage.getItem(seenKey);
      } catch {
        refresh();
      }
    };
    document.addEventListener('visibilitychange', recheck);
    const storage = (event: StorageEvent) => {
      if (event.key === feedbackIdentityEvent) changeSession();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    const changeSession = () => {
      resetPrismSession();
      refresh();
    };
    const cleanupChoice = subscribe(() => {
      if (readChoice() !== 'yes') resetPrismSession();
    });
    window.addEventListener('raui-session-changed', changeSession);
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', restore);
    return () => {
      generation++;
      document.removeEventListener('visibilitychange', recheck);
      cleanupChoice();
      window.removeEventListener('raui-session-changed', changeSession);
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', restore);
    };
  }, [signedIn]);
  return visitor ? (
    <Chat
      key={revision + '-' + visitor.role}
      visitor={visitor}
      formId={formId}
    />
  ) : null;
}
