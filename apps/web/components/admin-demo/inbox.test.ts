import { expect, test } from 'vitest';
import { answer, macros, suggestMacro, threads, type Thread } from './inbox';

const incoming = (text: string): Thread => ({
  ...threads[0]!,
  unread: true,
  messages: [{ from: 'user', text, time: '10:00' }],
});

test('the inbox starts with three unread conversations and one resolved case', () => {
  expect(threads.filter((thread) => thread.unread)).toHaveLength(3);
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
