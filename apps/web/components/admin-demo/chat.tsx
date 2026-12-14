import { useEffect, useRef, useState } from 'react';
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
import { Avatar, SearchBox, Empty } from './common';
import { suggestMacro, type Thread } from './inbox';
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
export function Inbox({ view, run, go, open, target, busy }: Desk) {
  const { threads, macros } = view;
  const [query, search] = useState(''),
    [mode, setMode] = useState('all'),
    [drafts, write] = useState<Record<string, string>>({}),
    [short, expand] = useState(false);
  const key = useRef<{ id: string; text: string; requestId: string } | null>(
    null,
  );
  const field = useRef<HTMLTextAreaElement>(null),
    list = useRef<HTMLDivElement>(null);
  const rows = threads.filter(
    (t) =>
      (mode === 'all' || (mode === 'closed' ? t.closed : t.unread)) &&
      [t.id, t.name, t.topic, ...t.messages.map((m) => m.text)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const thread = threads.find((t) => t.id === target) ?? rows[0];
  const draft = thread ? (drafts[thread.id] ?? '') : '';
  const suggested = thread ? suggestMacro(thread, macros) : undefined;
  const store = (text: string) => {
    if (thread) write((old) => ({ ...old, [thread.id]: text }));
  };
  const insert = (text: string) => {
    if (!thread || thread.closed) return;
    const next = draft.trim() ? draft.trimEnd() + '\n' + text : text;
    if (next.length > 3000) return;
    store(next);
    expand(false);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(next.length, next.length);
    });
  };
  const reply = async () => {
    if (!thread || !draft.trim() || busy) return;
    if (key.current?.id !== thread.id || key.current.text !== draft)
      key.current = {
        id: thread.id,
        text: draft,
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
  }, [thread?.id, thread?.messages.length]);
  const choose = (row: Thread) => {
    go('chat', row.id);
    expand(false);
    if (row.unread) void run({ op: 'read', id: row.id });
  };
  const unread = threads.filter((t) => t.unread).length;
  return (
    <>
      <div className="rd-heading">
        <div className="rd-row">
          <h1>Обращения</h1>
          {!!unread && (
            <span className="rd-badge rd-blue">
              {unread}{' '}
              {unread % 10 === 1 && unread % 100 !== 11 ? 'новое' : 'новых'}
            </span>
          )}
        </div>
        <button
          className="rd-outline rd-showmacros"
          onClick={() => expand(!short)}
        >
          <ClipboardList size={17} />
          Шаблоны
        </button>
      </div>
      <div
        className={
          'rd-card rd-inbox ' +
          (target ? 'rd-discuss ' : '') +
          (short ? 'rd-suggest' : '')
        }
      >
        <div className="rd-threads">
          <SearchBox
            label="Поиск по обращениям"
            value={query}
            onChange={search}
          />
          <div className="rd-tabs">
            {['Все', 'Новые', 'Закрытые'].map((name, i) => (
              <button
                key={name}
                aria-pressed={mode === ['all', 'new', 'closed'][i]}
                onClick={() => {
                  setMode(['all', 'new', 'closed'][i]!);
                  go('chat');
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
                    {t.unread && <i aria-label="Новое" />}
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
                  onClick={() => go('chat')}
                  aria-label="К обращениям"
                >
                  <ArrowLeft size={18} />
                </button>
                <Avatar name={thread.name} size={40} />
                <div className="rd-column">
                  <b>{thread.name}</b>
                  <small>
                    {thread.role} · № {thread.id}
                  </small>
                </div>
                <div className="rd-spacer" />
                <button
                  className="rd-resolve"
                  disabled={busy}
                  onClick={() =>
                    run(
                      { op: thread.closed ? 'reopen' : 'close', id: thread.id },
                      thread.closed ? 'Обращение открыто' : 'Обращение закрыто',
                    )
                  }
                >
                  {thread.closed ? (
                    <RotateCcw size={16} />
                  ) : (
                    <CheckCircle2 size={16} />
                  )}
                  {thread.closed ? 'Открыть' : 'Решено'}
                </button>
              </div>
              <div
                className="rd-scroll rd-messages"
                ref={list}
                role="log"
                aria-label="Переписка"
              >
                <span className="rd-today">Сегодня</span>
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
                      onClick={() => insert(suggested.text)}
                      disabled={draft.length + suggested.text.length >= 3000}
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
                      rows={3}
                      value={draft}
                      aria-label="Ответ пользователю"
                      placeholder="Напишите ответ…"
                      maxLength={3000}
                      onChange={(e) => store(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          void reply();
                        }
                      }}
                    />
                    <div className="rd-row">
                      <small>Ctrl + Enter</small>
                      <div className="rd-spacer" />
                      <button
                        className="rd-primary"
                        disabled={busy || !draft.trim()}
                        onClick={reply}
                      >
                        Отправить
                        <SendHorizontal size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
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
                    <Message open={open} text={suggested.text} />
                  </p>
                  <button
                    className="rd-outline"
                    disabled={draft.length + suggested.text.length >= 3000}
                    onClick={() => insert(suggested.text)}
                  >
                    Вставить ответ
                    <ArrowUpRight size={16} />
                  </button>
                </div>
              )}
              <small>Быстрые ответы</small>
              {macros.map((m) => (
                <div key={m.id} className="rd-macro">
                  <button
                    title={m.text}
                    disabled={
                      thread.closed || draft.length + m.text.length >= 3000
                    }
                    onClick={() => insert(m.text)}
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
              ))}
            </div>
          </>
        ) : (
          <Empty>Выберите обращение</Empty>
        )}
      </div>
    </>
  );
}
