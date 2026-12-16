import { recordStatisticsGoal } from './metrika';
import { readChoice } from './statistics-choice';
import type { PrismTopic } from './fox-answers';
import { prismLabels } from './prism-topics';

type Action = 'open' | 'close' | 'support' | 'question' | 'quick';
type Session = { id: string; at: number };
const lifetime = 30 * 60 * 1000;
const key = 'raui_prism_tab';
let inMemory: Session | undefined;
export function resetPrismSession() {
  inMemory = undefined;
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* No storage. */
  }
}
function activeSession(now: number) {
  let current = inMemory;
  try {
    current =
      (JSON.parse(sessionStorage.getItem(key) ?? 'null') as Session | null) ??
      undefined;
  } catch {
    /* The tab still works without storage. */
  }
  if (
    current &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(current.id) &&
    now >= current.at &&
    now - current.at < lifetime
  )
    return current.id;
  return undefined;
}

function post(path: 'events' | 'feedback', body: object) {
  return fetch('/api/v1/prism/' + path, {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

// Never pass a question, answer, user, URL or the comment to an event.
export function trackPrism(action: Action, topic?: PrismTopic) {
  if (readChoice() !== 'yes') {
    resetPrismSession();
    return;
  }
  try {
    if (
      (action === 'question' || action === 'quick') !== (topic !== undefined) ||
      (topic !== undefined && !Object.hasOwn(prismLabels, topic))
    )
      return;
    const at = Date.now();
    const previous = activeSession(at);
    if (!previous && action === 'close') return;
    const sessionId = previous ?? crypto.randomUUID();
    inMemory = { id: sessionId, at };
    try {
      sessionStorage.setItem(key, JSON.stringify(inMemory));
    } catch {
      /* In-memory only. */
    }
    const emit = (kind: Action | 'reopen', subject?: PrismTopic) => {
      void post('events', {
        eventId: crypto.randomUUID(),
        sessionId,
        kind,
        topic: subject,
      }).catch(() => {
        /* Metrics must not affect navigation. */
      });
    };
    if (!previous && action !== 'open') emit('open');
    emit(action === 'open' && previous ? 'reopen' : action, topic);
    // Goals only reflect explicit actions. The synthetic session start above
    // and topic, session, event and answer identifiers stay on the portal.
    if (action === 'open') recordStatisticsGoal('assistant_open');
    if (action === 'question') recordStatisticsGoal('assistant_question');
    if (action === 'support') recordStatisticsGoal('assistant_to_support');
  } catch {
    /* Chat still works when browser APIs are unavailable. */
  }
}

export async function sendPrismFeedback(
  answerId: string,
  topic: PrismTopic,
  helpful: boolean,
  comment?: string,
) {
  const measureVote = comment === undefined && readChoice() === 'yes';
  const res = await post('feedback', { answerId, topic, helpful, comment });
  if (res.status === 400) return 'invalid';
  if (!res.ok) return 'error';
  if ((await res.json()).accepted !== true) return 'disabled';
  // The optional comment updates the original vote without counting it again.
  if (measureVote && readChoice() === 'yes') {
    try {
      recordStatisticsGoal(
        helpful ? 'assistant_helpful' : 'assistant_not_helpful',
      );
    } catch {
      /* A statistics failure cannot undo an accepted vote. */
    }
  }
  return 'saved';
}

export async function prismEnabled(signal: AbortSignal) {
  const response = await fetch('/api/v1/prism/config', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
  });
  return response.ok && (await response.json()).enabled === true;
}
