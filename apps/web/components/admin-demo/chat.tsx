import { useContext, useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  MessageSquareText,
  Pencil,
  Plus,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { Desk, Open } from './model';
import { Avatar, SearchBox, Empty, StaffMode } from './common';
import { formatMacro, isUnread, suggestMacro, type Thread } from './inbox';

type ChatFilter = { mode: 'all' | 'new' | 'closed'; query: string };
export const initialFilter: ChatFilter = { mode: 'all', query: '' };
export function filterThreads(threads: Thread[], { mode, query }: ChatFilter) {
  const term = query.trim().toLowerCase();
  return threads.filter(
    (t) =>
      (mode === 'all' || (mode === 'closed' ? t.closed : isUnread(t))) &&
      (!term ||
        [t.id, t.listingId, t.name, t.topic, ...t.messages.map((m) => m.text)]
          .join(' ')
          .toLowerCase()
          .includes(term)),
  );
}

const draftText = (text: string) =>
  text
    .replaceAll('#rules', '[Открыть правила]')
    .replaceAll('#calculator', '[Открыть калькулятор]');
const messageText = (text: string) =>
  text
    .replaceAll('[Открыть правила]', '#rules')
    .replaceAll('[Открыть калькулятор]', '#calculator');
export function Message({ text, open }: { text: string; open: Open }) {
  return (
    <>
      {text.split(/(#calculator|#rules)/g).map((part, i) =>
        part === '#calculator' || part === '#rules' ? (
          <a
            key={i}
            href={part}
            onClick={(e) => {
              e.preventDefault();
              open(part === '#rules' ? 'rules' : 'calculator');
            }}
          >
            {part === '#rules' ? 'Открыть правила' : 'Открыть калькулятор'}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}
export function Inbox({
  view,
  run,
  go,
  open,
  target,
  busy,
  unreadChats,
  rows,
  filter,
  onFilter,
}: Desk & {
  rows: Thread[];
  filter: ChatFilter;
  onFilter: (filter: ChatFilter) => void;
}) {
  const { threads, macros } = view;
  const staff = useContext(StaffMode);
  const limit = staff ? 2000 : 3000;
  const { query, mode } = filter;
  const [initialId] = useState(rows[0]?.id);
  const [drafts, write] = useState<Record<string, string>>({}),
    [short, expand] = useState(false);
  const key = useRef<{ id: string; text: string; requestId: string } | null>(
    null,
  );
  const field = useRef<HTMLTextAreaElement>(null),
    list = useRef<HTMLDivElement>(null);
  const thread =
    threads.find((t) => t.id === target) ??
    rows.find((t) => t.id === initialId) ??
    rows[0];
  const draft = thread ? (drafts[thread.id] ?? '') : '';
  const canShowTemplates = !staff || Boolean(thread && !thread.closed);
  const warningId = useId();
  const suggested = thread ? suggestMacro(thread, macros) : undefined;
  const suggestion = suggested && thread ? formatMacro(suggested, thread) : '';
  const store = (text: string) => {
    if (thread) write((old) => ({ ...old, [thread.id]: text }));
  };
  const combined = (text: string) =>
    (draft.trim() ? draft.trimEnd() + '\n' : '') + draftText(text);
  const insert = (text: string) => {
    if (!thread || thread.closed) return;
    const next = combined(text);
    if (next.length > limit) return;
    store(next);
    expand(false);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(next.length, next.length);
    });
  };
  const reply = async () => {
    if (!thread || thread.closed || !draft.trim() || busy) return;
    const text = staff ? draft.trim() : messageText(draft);
    if (key.current?.id !== thread.id || key.current.text !== text)
      key.current = {
        id: thread.id,
        text,
        requestId: crypto.randomUUID(),
      };
    if (await run({ op: 'reply', ...key.current })) {
      key.current = null;
      store('');
      field.current?.focus();
    }
  };
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [thread?.id, thread?.messages.length, thread?.closed, target]);
  const choose = (row: Thread) => {
    go('chat', row.id);
    expand(false);
  };
  return (
    <>
      <div className="rd-heading">
        <div className="rd-row">
          <h1>Обращения</h1>
          {!!unreadChats && (
            <span className="rd-badge rd-blue" aria-live="polite">
              {unreadChats}{' '}
              {unreadChats % 10 === 1 && unreadChats % 100 !== 11
                ? 'новое'
                : 'новых'}
            </span>
          )}
        </div>
        {canShowTemplates && (
          <button
            className="rd-outline rd-showmacros"
            aria-label="Шаблоны"
            disabled={!thread}
            onClick={() => expand(!short)}
          >
            <ClipboardList size={17} />
            <span>Шаблоны</span>
          </button>
        )}
      </div>
      <div
        className={
          'rd-card rd-inbox ' +
          (target ? 'rd-discuss ' : '') +
          (short && canShowTemplates ? 'rd-suggest' : '')
        }
      >
        <div className="rd-threads">
          <SearchBox
            label="Поиск по обращениям"
            value={query}
            onChange={(value) => onFilter({ mode, query: value })}
          />
          <div className="rd-tabs">
            {['Все', 'Новые', 'Закрытые'].map((name, i) => (
              <button
                key={name}
                aria-pressed={mode === ['all', 'new', 'closed'][i]}
                onClick={() => {
                  onFilter({
                    mode: (['all', 'new', 'closed'] as const)[i]!,
                    query,
                  });
                  expand(false);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="rd-scroll">
            {rows.map((t) => (
              <button
                key={t.id}
                className="rd-thread"
                aria-pressed={t.id === thread?.id}
                onClick={() => choose(t)}
              >
                <Avatar name={t.name} size={38} />
                <span>
                  <span className="rd-line">
                    <b>{t.name}</b>
                    <small>{t.messages.at(-1)?.time}</small>
                  </span>
                  <span className="rd-line">
                    <span>{t.topic}</span>
                    {isUnread(t) && (
                      <i
                        role="img"
                        aria-label="Новое"
                        title="Непрочитанное обращение"
                      />
                    )}
                  </span>
                </span>
              </button>
            ))}
            {!rows.length && <Empty>Обращений нет</Empty>}
          </div>
        </div>
        {thread ? (
          <>
            <div className="rd-dialog">
              <div className="rd-dialogtop rd-row">
                <button
                  className="rd-icon rd-back"
                  onClick={() => onFilter(filter)}
                  aria-label="К обращениям"
                >
                  <ArrowLeft size={18} />
                </button>
                <Avatar name={thread.name} size={40} />
                <div className="rd-column">
                  <div className="rd-chatname">
                    <b>{thread.name}</b>
                    <span
                      role="status"
                      className={
                        'rd-badge ' + (thread.closed ? 'rd-green' : 'rd-blue')
                      }
                    >
                      {thread.closed ? 'Закрыто' : 'В работе'}
                    </span>
                  </div>
                  <small>
                    {thread.role} · {staff ? thread.topic : '№ ' + thread.id}
                  </small>
                </div>
                <div className="rd-spacer" />
                {!staff && (
                  <button
                    className="rd-resolve"
                    disabled={busy}
                    onClick={() =>
                      run({
                        op: thread.closed ? 'reopen' : 'close',
                        id: thread.id,
                      })
                    }
                  >
                    {thread.closed ? (
                      <RotateCcw size={16} />
                    ) : (
                      <CheckCircle2 size={16} />
                    )}
                    {thread.closed ? 'Вернуть в работу' : 'Закрыть'}
                  </button>
                )}
              </div>
              <div
                className="rd-scroll rd-messages"
                ref={list}
                role="log"
                aria-label="Переписка"
              >
                {!staff && <span className="rd-today">Сегодня</span>}
                {thread.messages.map((m, i) => (
                  <div
                    key={i}
                    className={
                      'rd-balloon ' + (m.from === 'user' ? '' : 'rd-outgoing')
                    }
                  >
                    <div>
                      <Message text={m.text} open={open} />
                    </div>
                    <small>
                      {m.time}
                      {m.from === 'admin' && <CheckCheck size={14} />}
                    </small>
                  </div>
                ))}
              </div>
              {thread.closed ? (
                <div className="rd-empty">Обращение закрыто</div>
              ) : (
                <div className="rd-compose">
                  {suggested && (
                    <button
                      className="rd-assist"
                      onClick={() => insert(suggestion)}
                      disabled={busy || combined(suggestion).length > limit}
                    >
                      <Sparkles size={16} />
                      {suggested.title}
                      <ArrowUpRight size={15} />
                    </button>
                  )}
                  <div>
                    <textarea
                      key={thread.id}
                      disabled={busy}
                      ref={field}
                      rows={draft.length > 110 ? 5 : 3}
                      value={draft}
                      aria-label="Ответ пользователю"
                      aria-describedby={staff ? warningId : undefined}
                      placeholder="Напишите ответ…"
                      maxLength={limit}
                      onChange={(e) => store(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          !e.nativeEvent.isComposing &&
                          e.key === 'Enter' &&
                          (e.ctrlKey || e.metaKey)
                        ) {
                          e.preventDefault();
                          if (!e.repeat) void reply();
                        }
                      }}
                    />
                    {staff && (
                      <small id={warningId} className="rd-reply-warning">
                        Можно отправить только один ответ. После отправки
                        обращение закроется.
                      </small>
                    )}
                    <div className="rd-row">
                      <small
                        className={staff ? 'rd-staff-shortcut' : undefined}
                      >
                        Ctrl + Enter
                      </small>
                      <div className="rd-spacer" />
                      <button
                        className="rd-primary"
                        aria-describedby={staff ? warningId : undefined}
                        disabled={busy || !draft.trim()}
                        onClick={reply}
                      >
                        {staff ? 'Ответить и закрыть' : 'Отправить'}
                        <SendHorizontal size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            {canShowTemplates && (
              <div className="rd-macros rd-scroll">
                <div className="rd-line">
                  <h2>Шаблоны</h2>
                  {view.owner && (
                    <button
                      className="rd-icon"
                      onClick={() => open('macro')}
                      aria-label="Создать шаблон"
                    >
                      <Plus size={19} />
                    </button>
                  )}
                  <button
                    aria-label="Закрыть шаблоны"
                    className="rd-icon rd-showmacros"
                    onClick={() => expand(false)}
                  >
                    <X size={17} />
                  </button>
                </div>
                {suggested && (
                  <div className="rd-smart">
                    <div className="rd-row">
                      <Sparkles size={16} />
                      Подсказка ИИ
                    </div>
                    <b>{suggested.title}</b>
                    <p>
                      <Message open={open} text={suggestion} />
                    </p>
                    <button
                      className="rd-outline"
                      disabled={busy || combined(suggestion).length > limit}
                      onClick={() => insert(suggestion)}
                    >
                      Вставить ответ
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                )}
                <small>Быстрые ответы</small>
                {macros.map((m) => {
                  const text = formatMacro(m, thread);
                  return (
                    <div key={m.id} className="rd-macro">
                      <button
                        title={draftText(text)}
                        disabled={
                          busy || thread.closed || combined(text).length > limit
                        }
                        onClick={() => insert(text)}
                      >
                        <MessageSquareText size={16} />
                        {m.title}
                        {!view.owner && <ChevronRight size={14} />}
                      </button>
                      {view.owner && (
                        <button
                          className="rd-icon"
                          aria-label={'Изменить шаблон ' + m.title}
                          onClick={() => open('macro', m.id)}
                        >
                          <Pencil size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <Empty>Выберите обращение</Empty>
        )}
      </div>
    </>
  );
}
