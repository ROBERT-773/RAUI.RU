'use client';
import {
  useEffect,
  useRef,
  useState,
  useCallback,
  type FormEvent,
} from 'react';
import { ArrowRight, LockKeyhole, X } from 'lucide-react';
import { Button } from '../ui/button';
import { Drawer } from '../ui/drawer';
import {
  sections,
  type Snapshot,
  type Run,
  type Command,
  type Open,
  type Go,
  type Result,
  type Panel,
  type Desk,
} from './model';
import { Sidebar, StaffMedia, Topbar } from './common';
import { endpoint, previewMedia } from './preview-media';
import { Overview } from './overview';
import { Moderation } from './review';
import { Inbox, filterThreads, initialFilter } from './chat';
import { countUnread, isUnread } from './inbox';
import { Management, Details, panelTitles } from './management';
async function request(command?: Command) {
  const res = await fetch(
    endpoint,
    command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
          cache: 'no-store',
        }
      : { cache: 'no-store' },
  );
  const data = (await res.json()) as Result;
  return { res, data };
}
export default function AdminDemo() {
  return (
    <StaffMedia.Provider value={previewMedia}>
      <Workspace />
    </StaffMedia.Provider>
  );
}

function Workspace() {
  const [view, setView] = useState<Snapshot>(),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [invite, setInvite] = useState('');
  const [page, setPage] = useState(''),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [collapsed, collapse] = useState(false);
  const [sheet, setSheet] = useState<{ panel: Panel; id: string }>(),
    [mail, setMail] = useState<Result['mail']>();
  const [chatFilter, setChatFilter] = useState(initialFilter);
  const returnTo = useRef<HTMLElement | null>(null),
    generation = useRef(0),
    working = useRef(false),
    booted = useRef(false),
    identity = useRef('');
  const clear = useCallback(() => {
    setChatFilter(initialFilter);
    setSheet(undefined);
    setMail(undefined);
    setView(undefined);
    setPage('');
    setNotice('');
    identity.current = '';
  }, []);
  const update = useCallback((data: Snapshot) => {
    const role = data.me.id + data.me.rights.join('-');
    if (identity.current && role !== identity.current) {
      setChatFilter(initialFilter);
      setSheet(undefined);
      setMail(undefined);
    }
    identity.current = role;
    setView(data);
  }, []);
  const sync = useCallback(async () => {
    if (working.current) return;
    const n = ++generation.current;
    try {
      const { res, data } = await request();
      if (generation.current !== n) return;
      if (res.status === 401) {
        clear();
        return;
      }
      if (!data.view) throw Error();
      update(data.view);
    } catch {
      if (generation.current === n)
        setError('Не удалось обновить данные. Проверьте подключение к стенду.');
    } finally {
      setLoading(false);
    }
  }, [clear, update]);
  const run = useCallback<Run>(
    async (cmd, note) => {
      if (working.current) return;
      generation.current++;
      working.current = true;
      setBusy(true);
      setError('');
      setNotice('');
      try {
        const { res, data } = await request(cmd);
        if (res.status === 401) clear();
        if (!res.ok) {
          setError(data.error || 'Действие недоступно.');
          return;
        }
        if (cmd.op === 'logout') {
          clear();
          history.replaceState(null, '', location.pathname);
          return data;
        }
        if (data.view) update(data.view);
        if (cmd.op === 'accept' || cmd.op === 'login') {
          setInvite('');
          setPage('');
          history.replaceState(null, '', location.pathname);
        }
        if (data.mail) setMail(data.mail);
        if (note) setNotice(note);
        return data;
      } catch {
        setError('Стенд не отвечает. Обновите страницу.');
      } finally {
        working.current = false;
        setBusy(false);
        setLoading(false);
      }
    },
    [clear, update],
  );
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    queueMicrotask(() => {
      const hash = location.hash.slice(1);
      if (hash.startsWith('invite=') || hash.startsWith('owner=')) {
        history.replaceState(null, '', location.pathname);
        if (hash.startsWith('invite=')) {
          setInvite(hash.slice(7));
          setLoading(false);
        } else
          void run({
            op: 'login',
            email: 'owner@raui.test',
            password: hash.slice(6),
          });
      } else {
        setPage(hash);
        void sync();
      }
    });
  }, [run, sync]);
  const hide = () => {
    setSheet(undefined);
    setMail(undefined);
    setError('');
  };
  const open = useCallback<Open>(
    (panel, id = '') => {
      if (!sheet) returnTo.current = document.activeElement as HTMLElement;
      setError('');
      setSheet({ panel, id });
    },
    [sheet],
  );
  const signedIn = !!view;
  useEffect(() => {
    if (!signedIn) return;
    const change = () => {
      setChatFilter(initialFilter);
      setPage(location.hash.slice(1));
      setSheet(undefined);
      setError('');
    };
    const keyboard = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open('search');
      }
    };
    const tick = () => {
      if (!document.hidden) void sync();
    };
    window.addEventListener('focus', tick);
    window.addEventListener('hashchange', change);
    window.addEventListener('keydown', keyboard);
    const interval = setInterval(
      tick,
      page.split('/')[0] === 'chat' ? 5000 : 15000,
    );
    return () => {
      clearInterval(interval);
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('hashchange', change);
      window.removeEventListener('focus', tick);
    };
  }, [signedIn, sync, open, page]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 3200);
    return () => clearTimeout(t);
  }, [notice]);
  function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      password = String(form.get('password'));
    if (invite)
      void run({
        op: 'accept',
        name: String(form.get('name')),
        password,
        token: invite,
      });
    else void run({ op: 'login', email: String(form.get('email')), password });
  }
  const go: Go = (tab, id = '') => {
    hide();
    if (tab !== 'chat' || !id || sheet) setChatFilter(initialFilter);
    if (
      tab === 'chat' &&
      id &&
      view?.threads.some((t) => t.id === id && isUnread(t))
    ) {
      void run({ op: 'read', id });
    }
    const path = tab + (id ? '/' + id : '');
    setPage(path);
    if (location.hash.slice(1) !== path)
      history.pushState(null, '', '#' + path);
    window.scrollTo(0, 0);
  };
  if (loading || !view)
    return (
      <main id="content" className="rd rd-entry">
        <form onSubmit={login} className="rd-card rd-stack">
          <img
            width="112"
            height="46"
            src="/raui-logo-sapphire-light.svg"
            alt="РАУИ"
          />
          {loading ? (
            <p role="status">Открываем кабинет…</p>
          ) : (
            <>
              <h1>
                {invite ? 'Приглашение в команду' : 'Вход для сотрудников'}
              </h1>
              <p>
                {invite
                  ? 'Укажите имя и создайте пароль модератора. Вход сменит текущий профиль стенда во всех вкладках этого браузера.'
                  : 'Локальный стенд РАУИ · Тестовые данные'}
              </p>
              {invite ? (
                <label>
                  Имя и фамилия
                  <input
                    name="name"
                    required
                    maxLength={60}
                    autoComplete="name"
                  />
                </label>
              ) : (
                <label>
                  Электронная почта
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="username"
                  />
                </label>
              )}
              <label>
                {invite ? 'Пароль от 12 символов' : 'Пароль'}
                <input
                  type="password"
                  name="password"
                  minLength={invite ? 12 : 1}
                  maxLength={256}
                  required
                  autoComplete={invite ? 'new-password' : 'current-password'}
                />
              </label>
              {error && (
                <div role="alert" className="rd-alert">
                  {error}
                </div>
              )}
              <Button disabled={busy} className="rd-primary" type="submit">
                {invite ? 'Принять приглашение' : 'Войти'}
                <ArrowRight size={18} />
              </Button>
              {invite && (
                <button
                  type="button"
                  onClick={() => {
                    setInvite('');
                    setError('');
                  }}
                >
                  Вернуться ко входу
                </button>
              )}
              <small>
                <LockKeyhole size={13} /> Отдельный вход на тестовый стенд
              </small>
            </>
          )}
        </form>
      </main>
    );
  const allowed = sections(view.me);
  const [section, target = ''] = page.split('/');
  const tab = allowed.find((t) => t === section) ?? allowed[0]!;
  const chatRows =
    tab === 'chat' ? filterThreads(view.threads, chatFilter) : view.threads;
  const desk: Desk = {
    tab,
    view,
    target,
    go,
    open,
    busy,
    run,
    unreadChats: countUnread(chatRows),
  };
  return (
    <div className={'rd rd-layout' + (collapsed ? ' rd-compact' : '')}>
      <aside>
        <Sidebar desk={desk} collapse={() => collapse(!collapsed)} />
      </aside>
      <div className="rd-workspace">
        <Topbar desk={desk} />
        <main
          className="rd-main"
          id="content"
          key={tab + view.me.id + view.me.rights.join('-')}
        >
          {tab === 'overview' && view.owner ? (
            <Overview {...desk} />
          ) : tab === 'moderation' ? (
            <Moderation {...desk} />
          ) : tab === 'chat' ? (
            <Inbox
              {...desk}
              rows={chatRows}
              filter={chatFilter}
              onFilter={(next) => {
                if (target) go('chat');
                setChatFilter(next);
              }}
            />
          ) : (
            <Management {...desk} />
          )}
        </main>
      </div>
      {error && !sheet && (
        <div className="rd-toast rd-alert" role="alert">
          {error}
          <button onClick={() => setError('')} aria-label="Закрыть сообщение">
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="rd-toast">
          {notice}
        </div>
      )}
      <Drawer
        open={!!sheet}
        onOpenChange={(show) => {
          if (!show) hide();
        }}
        title={sheet ? panelTitles[sheet.panel] : ''}
        appearance="navy"
        returnFocus={returnTo}
      >
        {sheet && (
          <div className="rd rd-sheet" data-admin-panel={sheet.panel}>
            <Details
              key={sheet.panel + sheet.id}
              {...desk}
              {...sheet}
              hide={hide}
              mail={mail}
            />
            {error && (
              <div role="alert" className="rd-alert">
                {error}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
