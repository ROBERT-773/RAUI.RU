import { expect, test } from 'vitest';
import {
  answer,
  countUnread,
  formatMacro,
  isUnread,
  macros,
  suggestMacro,
  type Thread,
} from './inbox';
import { threads } from './fixtures';

const incoming = (text: string): Thread => ({
  ...threads[0]!,
  unread: true,
  messages: [{ from: 'user', text, time: '10:00' }],
});

test('the initial unread counter includes all four pending contacts', () => {
  expect(threads.filter(isUnread).map((t) => t.name)).toEqual([
    'Алексей Орлов',
    'Ирина Белова',
    'Дмитрий Волков',
    'Анна Крылова',
  ]);
  expect(countUnread(threads)).toBe(4);
  expect(
    countUnread(
      threads.map((t) => (t.id === '1054' ? { ...t, unread: false } : t)),
    ),
  ).toBe(3);
  expect(threads.filter((thread) => thread.closed)).toHaveLength(1);
  expect(new Set(threads.map((thread) => thread.id)).size).toBe(threads.length);
  expect(threads.map((thread) => suggestMacro(thread, macros)?.id)).toEqual([
    'moderation',
    'mortgage',
    'photos',
    'pro',
    'payment',
    'access',
    'listing',
    undefined,
  ]);
  expect(suggestMacro(threads[0]!, macros)?.text).toContain('#rules');
  expect(suggestMacro(threads[1]!, macros)?.text).toContain('#calculator');
});

test('one dot per unread conversation, regardless of message count', () => {
  const question = incoming('Почему фото на модерации?');
  question.messages.push({ from: 'user', text: 'Уточните', time: '10:01' });
  const rows = [
    question,
    { ...question, id: '2', closed: true },
    { ...question, id: '3', unread: false },
  ];
  expect(rows.filter(isUnread)).toEqual([question]);
  expect(countUnread(rows)).toBe(1);
  expect(countUnread([answer(question, 'Проверяем.', '10:02')])).toBe(0);
  expect(countUnread([])).toBe(0);
});

test('the moderation suggestion and quick reply use the same listing number', () => {
  const thread = threads[0]!;
  const suggestion = suggestMacro(thread, macros)!;
  const response = formatMacro(suggestion, thread);
  expect(response).toContain('Объявление №42816 проходит проверку.');
  expect(response).not.toContain(thread.id);
  expect(response).toBe(formatMacro(macros[0]!, thread));
  expect(suggestion.text).not.toContain('42816');
  expect(formatMacro(macros[1]!, thread)).toBe(macros[1]!.text);
});

test('listing references follow the latest customer message and preserve edited templates', () => {
  const edited = { ...macros[0]!, text: 'Спасибо, проверим. #rules' };
  const thread = incoming('Где объявление №72159?');
  thread.messages.push({
    from: 'admin',
    text: 'Объявление №10001',
    time: '10:02',
  });
  expect(formatMacro(edited, thread)).toBe('Объявление №72159. ' + edited.text);
  thread.messages.push({ from: 'user', text: 'Платёж №25', time: '10:03' });
  expect(formatMacro(edited, thread)).toBe(edited.text);
});

test.each([
  'Почему объявление на проверке?',
  '№42816',
  'Обращение №1058. Объявление не видно.',
  'Чек №42816. Объявление на проверке.',
  'Объявление №123 и №456',
  'Объявление №123abc',
])('does not infer a listing from %s', (message) => {
  const macro = macros[0]!;
  expect(formatMacro(macro, incoming(message))).toBe(macro.text);
});

test('the last incoming question takes precedence over past messages, topic and staff replies', () => {
  const thread = incoming('Почему фото на модерации?');
  thread.messages.push(
    { from: 'user', text: 'Какой ПЛАТЁЖ по ИПОТЕКЕ?', time: '10:01' },
    { from: 'admin', text: 'Проверю статус оплаты.', time: '10:02' },
  );
  expect(suggestMacro(thread, macros)?.id).toBe('mortgage');
  expect(suggestMacro(incoming('Фото всё ещё на проверке'), macros)?.id).toBe(
    'moderation',
  );
});

test('suggestions use the current templates and stay empty when none is applicable', () => {
  const thread = incoming('Ипотечный калькулятор есть?');
  const current = {
    id: 'mortgage',
    title: 'Новый',
    text: 'Открыть #calculator',
  };
  expect(suggestMacro(thread, [current])).toEqual(current);
  expect(suggestMacro(thread, [])).toBeUndefined();
  expect(suggestMacro(incoming('Добрый день!'), macros)).toBeUndefined();
  expect(suggestMacro({ ...thread, messages: [] }, macros)).toBeUndefined();
  expect(suggestMacro({ ...thread, closed: true }, macros)).toBeUndefined();
});

test('answer appends a local admin message and reads the thread without mutating it', () => {
  const thread = incoming('Можно уточнить?');
  const updated = answer(thread, '  Да, конечно. \n', '10:02');
  expect(updated.messages).toEqual([
    ...thread.messages,
    { from: 'admin', text: 'Да, конечно.', time: '10:02' },
  ]);
  expect(updated.unread).toBe(false);
  expect(thread.messages).toHaveLength(1);
  expect(thread.unread).toBe(true);
  expect(answer(thread, '  ', '10:03')).toBe(thread);
  const closed = { ...thread, closed: true };
  expect(answer(closed, 'Повторный ответ', '10:04')).toBe(closed);
});
