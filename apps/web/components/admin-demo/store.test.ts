// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { owner } from './fixtures';
import {
  sections,
  visibleOffers,
  type Command,
  type Grant,
  type Result,
} from './model';
import { Denied, PreviewStore } from './store';

const origin = 'http://127.0.0.1:4270';
const email = 'support@example.test';
const secret = randomBytes(32).toString('hex');
const password = randomBytes(16).toString('hex');
let store: PreviewStore;
let admin: string;
const signIn = () =>
  store.login({ op: 'login', email: owner.email, password: secret });
const adminAction = (cmd: Command) => store.run(admin, cmd);
const office = () => store.view(admin).owner!;

beforeEach(() => {
  store = new PreviewStore(secret, origin, true);
  admin = signIn();
});
afterEach(() => {
  vi.useRealTimers();
});

function denied(status: number, action: () => unknown) {
  try {
    action();
  } catch (err) {
    expect(err).toBeInstanceOf(Denied);
    expect(err).toMatchObject({ status });
    return;
  }
  throw new Error('Expected refusal with status ' + status);
}

function invite(rights: Grant[]) {
  const { id } = adminAction({ op: 'invite', email, rights }).view.owner!
    .staff[0]!;
  const result: Result = adminAction({ op: 'mail', id });
  expect(result.mail?.to).toBe(email);
  const link = new URL(result.mail!.link);
  expect(link.origin + link.pathname).toBe(origin + '/admin/preview');
  const token = new URLSearchParams(link.hash.slice(1)).get('invite')!;
  expect(token).toBeTruthy();
  const accept = () =>
    store.accept({ op: 'accept', name: 'Мария', token, password });
  return { id, token, accept };
}

test('invitations grant only selected rights and are consumed once', () => {
  denied(400, () => invite([]));
  denied(400, () => invite(['admin' as Grant]));
  denied(409, () =>
    adminAction({ op: 'invite', email: owner.email, rights: ['text'] }),
  );
  const { id, token, accept } = invite(['photo', 'photo']);
  expect(office().staff[0]).toMatchObject({
    status: 'pending',
    rights: ['photo'],
  });
  expect(JSON.stringify(store.view(admin))).not.toContain(token);
  denied(409, () =>
    adminAction({ op: 'invite', email: email.toUpperCase(), rights: ['chat'] }),
  );
  denied(400, () =>
    store.accept({ op: 'accept', token, name: 'Мария', password: 'short' }),
  );
  adminAction({ op: 'rights', id, rights: ['reports'] });
  const key = accept();
  expect(store.view(key).me).toMatchObject({
    id,
    role: 'moderator',
    rights: ['reports'],
  });
  denied(410, accept);
  denied(410, () => adminAction({ op: 'mail', id }));
  denied(409, () => invite(['chat']));
  expect(JSON.stringify(store.view(admin))).not.toContain(password);
});

test('expired invitations can be replaced without visiting the team page first', () => {
  vi.useFakeTimers();
  const expired = invite(['reports']);
  vi.advanceTimersByTime(24 * 60 * 60 * 1000);
  denied(401, () => store.view(admin));
  admin = signIn();
  const replacement = invite(['text']);
  expect(replacement.id).not.toBe(expired.id);
  expect(office().staff.find((s) => s.id === expired.id)?.status).toBe(
    'expired',
  );
  denied(410, expired.accept);
  denied(410, () =>
    adminAction({ op: 'rights', id: expired.id, rights: ['chat'] }),
  );
  expect(store.view(replacement.accept()).me.rights).toEqual(['text']);
});

test('revocation cancels pending links, all active sessions and password access', () => {
  const first = invite(['text']);
  adminAction({ op: 'revoke', id: first.id });
  denied(410, first.accept);
  const next = invite(['photo']);
  const key = next.accept();
  const login = () => store.login({ op: 'login', email, password });
  const other = login();
  adminAction({ op: 'revoke', id: next.id });
  denied(401, () => store.view(key));
  denied(401, () => store.view(other));
  denied(401, login);
  expect(office().staff.every((s) => s.status === 'revoked')).toBe(true);
});

test('logout and the eight-hour expiry invalidate session access', () => {
  vi.useFakeTimers();
  const second = signIn();
  store.logout(admin);
  denied(401, () => store.view(admin));
  expect(store.view(second).me.role).toBe('admin');
  vi.advanceTimersByTime(8 * 60 * 60 * 1000);
  denied(401, () => store.photo(second, 'room-person'));
  denied(401, () => store.run(second, { op: 'export', id: '' }));
});

test('even a moderator with every grant cannot read owner data or perform admin commands', () => {
  const invited = invite(['text', 'photo', 'chat', 'reports']);
  const key = invited.accept();
  const me = store.view(key);
  expect(sections(me.me)).toEqual(['moderation', 'reports', 'chat']);
  expect(me.owner).toBeUndefined();
  const commands: Command[] = [
    { op: 'invite', email: 'another@example.test', rights: ['text'] },
    { op: 'mail', id: invited.id },
    { op: 'rights', id: invited.id, rights: ['chat'] },
    { op: 'revoke', id: invited.id },
    { op: 'settings', support: 'other@example.test', review: 'Ответ' },
    {
      op: 'account',
      id: office().accounts[0]!.id,
      key: 'banned',
      enabled: true,
    },
    { op: 'account', id: office().accounts[0]!.id, key: 'pro', enabled: true },
    { op: 'macro', id: '', title: 'Пример', text: 'Ответ' },
    { op: 'incoming', id: me.threads[0]!.id, text: 'Новый вопрос' },
    { op: 'export', id: '' },
  ];
  const before = store.view(admin);
  for (const command of commands) denied(403, () => store.run(key, command));
  me.me.rights.length = 0;
  expect(store.view(admin)).toEqual(before);
  expect(store.view(key).me.rights).toHaveLength(4);
});

test('photo and text roles cannot see or decide each other’s cases after a live grant change', () => {
  const invited = invite(['photo']);
  const key = invited.accept();
  const view = store.view(key);
  expect(
    view.queue.every(
      (x) =>
        x.ai && x.state === 'review' && x.kind === 'photo' && !x.description,
    ),
  ).toBe(true);
  expect(view.threads).toEqual([]);
  expect(view.macros).toEqual([]);
  expect(view.complaints).toEqual([]);
  const photo = view.queue[0]!;
  const text = store.view(admin).queue.find((c) => c.kind === 'text')!;
  expect(photo.photos).toHaveLength(24);
  store.photo(key, photo.photos[23]!);
  denied(403, () => store.photo(key, 'unknown'));
  const decide = (id: string, reason: string) =>
    store.run(key, { op: 'decision', id, reason });
  denied(400, () => decide(photo.id, 'Некорректное описание'));
  denied(404, () => decide(text.id, ''));
  adminAction({ op: 'rights', id: invited.id, rights: ['text'] });
  expect(office().audit[0]?.action).toContain(
    'Проверка фото → Проверка текста',
  );
  denied(403, () => store.photo(key, photo.photos[0]!));
  denied(404, () => decide(photo.id, ''));
  expect(
    store
      .view(key)
      .queue.every((x) => x.kind === 'text' && x.photos.length === 0),
  ).toBe(true);
  denied(400, () => decide(text.id, 'Люди на фотографии'));
  const offers = office().accounts.find((a) => a.id === text.owner)!.offers;
  const reason = 'Некорректное описание';
  decide(text.id, reason);
  expect(office().audit[0]?.action).toContain(reason);
  expect(office().audit[0]?.actor).toContain(email);
  expect(office().accounts.find((a) => a.id === text.owner)!.offers).toEqual(
    offers,
  );
  denied(404, () => decide(text.id, ''));
});

test('a ban hides existing listings and pending cases until restored, without affecting PRO', () => {
  const row = store.view(admin).queue[0]!;
  const account = () => office().accounts.find((a) => a.id === row.owner)!;
  const before = visibleOffers(account());
  expect(before.length).toBeGreaterThan(0);
  const set = (key: 'banned' | 'pro', enabled: boolean) =>
    adminAction({ op: 'account', id: row.owner, key, enabled });
  const approve = () => adminAction({ op: 'decision', id: row.id, reason: '' });
  set('banned', true);
  expect(visibleOffers(account())).toEqual([]);
  expect(store.view(admin).queue.some((c) => c.id === row.id)).toBe(false);
  denied(403, () => store.photo(admin, row.photos[23]!));
  denied(404, approve);
  set('pro', true);
  expect(visibleOffers(account())).toEqual([]);
  set('banned', false);
  expect(account().pro).toBe(true);
  expect(visibleOffers(account())).toEqual(before);
  approve();
  denied(404, approve);
  expect(account().offers).toHaveLength(before.length + 1);
  expect(account().offers.at(-1)).toContain(row.id);
  denied(403, () => store.photo(admin, row.photos[23]!));
});

test('a reply retry never creates a second message and rechecks permissions', () => {
  const agent = invite(['chat']);
  const key = agent.accept();
  const { id } = store.view(key).threads.find((t) => !t.closed && t.unread)!;
  const conversation = () =>
    store.view(admin).threads.find((t) => t.id === id)!;
  const count = conversation().messages.length;
  const reply = {
    op: 'reply',
    id,
    text: 'Проверим обращение.',
    requestId: 'retry',
  } as const;
  store.run(key, { op: 'read', id });
  expect(conversation().unread).toBe(false);
  store.run(key, reply);
  const after = office().audit;
  store.run(key, reply);
  expect(office().audit).toEqual(after);
  denied(409, () => store.run(key, { ...reply, text: 'Изменено' }));
  store.run(key, { op: 'close', id });
  store.run(key, reply);
  expect(conversation().messages).toHaveLength(count + 1);
  denied(409, () => store.run(key, { ...reply, requestId: 'new' }));
  store.run(key, { op: 'reopen', id });
  store.run(key, { ...reply, requestId: 'new' });
  expect(conversation().messages).toHaveLength(count + 2);
  adminAction({ op: 'rights', id: agent.id, rights: ['reports'] });
  denied(403, () => store.run(key, reply));
  expect(store.view(key).threads).toEqual([]);
});

test('new customer messages reopen the case and count its unread thread only once', () => {
  const key = invite(['chat']).accept();
  const inbox = () => store.view(key).threads;
  const unread = () => inbox().filter((t) => t.unread).length;
  const { id } = inbox().find((t, i) => i > 0 && !t.closed)!;
  const thread = () => inbox().find((t) => t.id === id)!;
  const send = (text: string) => adminAction({ op: 'incoming', id, text });
  store.run(key, { op: 'close', id });
  const before = unread();
  const initial = thread().messages.length;
  expect(thread()).toMatchObject({ closed: true, unread: false });
  const snapshot = store.view(admin);
  denied(400, () => send('   '));
  denied(400, () => send('x'.repeat(3001)));
  denied(404, () => adminAction({ op: 'incoming', id: 'missing', text: '?' }));
  expect(store.view(admin)).toEqual(snapshot);

  send('  Снова нужна помощь.  ');
  expect(inbox()[0]).toMatchObject({ id, closed: false, unread: true });
  expect(thread().messages.at(-1)).toEqual({
    from: 'user',
    text: 'Снова нужна помощь.',
    time: expect.stringMatching(/^\d{2}:\d{2}$/),
  });
  expect(unread()).toBe(before + 1);
  send('Как добавить фотографию?');
  expect(thread().messages).toHaveLength(initial + 2);
  expect(unread()).toBe(before + 1);
  expect(inbox().filter((t) => t.id === id)).toHaveLength(1);
  store.run(key, { op: 'read', id });
  expect(unread()).toBe(before);
  store.run(key, { op: 'close', id });
  expect(thread().closed).toBe(true);
  store.run(key, { op: 'reopen', id });
  expect(thread()).toMatchObject({ closed: false, unread: false });
});

test('a retried reply cannot clear the notification after a customer reopened the chat', () => {
  const key = invite(['chat']).accept();
  const { id } = store.view(key).threads[1]!;
  const reply = { op: 'reply', id, text: 'Ответ', requestId: 'old' } as const;
  store.run(key, reply);
  expect(store.view(admin).threads[0]?.id).toBe(id);
  store.run(key, { op: 'close', id });
  adminAction({ op: 'incoming', id, text: 'Есть ещё вопрос.' });
  const before = store.view(admin);
  store.run(key, reply);
  store.run(key, { op: 'reopen', id });
  expect(store.view(admin)).toEqual(before);
  const result = store.run(key, { ...reply, requestId: 'new' });
  const thread = result.view.threads[0]!;
  expect(thread).toMatchObject({ id, closed: false, unread: false });
  expect(thread.messages).toHaveLength(before.threads[0]!.messages.length + 1);
  expect(thread.messages.at(-1)?.from).toBe('admin');
});

test('complaints require an explicit grant and cannot be resolved twice', () => {
  const agent = invite(['chat']);
  const key = agent.accept();
  const id = store.view(admin).complaints.find((x) => x.status === 'open')!.id;
  const resolve = () =>
    store.run(key, { op: 'report', id, status: 'resolved' });
  denied(403, resolve);
  adminAction({ op: 'rights', id: agent.id, rights: ['reports'] });
  expect(store.view(key).queue).toEqual([]);
  expect(resolve().view.complaints.find((c) => c.id === id)?.status).toBe(
    'resolved',
  );
  denied(409, resolve);
  expect(office().audit[0]?.action).toContain(id);
});
