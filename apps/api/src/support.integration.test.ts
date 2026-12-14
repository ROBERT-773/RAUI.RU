import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { z } from 'zod';
const reference = z.object({ id: z.uuid() });
const queue = z.object({ items: z.array(reference) });
const ticket = z
  .object({
    listingId: z.uuid().nullable(),
    reply: z.string().nullable(),
    repliedAt: z.string().nullable(),
  })
  .passthrough();
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import {
  freshStaffBearer,
  staffBearerHash,
} from './test-helpers/staff-session';
import { migrate } from './modules/database/migrate';
import { SupportTickets } from './modules/product/support';

test('complaints require sign-in, guest support stays available and only staff can read the queue', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());
  await migrate(pool);
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const base = (await app.getUrl()) + '/v1/';
  async function member(
    role: 'admin' | 'buyer',
    active = true,
    verified = true,
    approval: 'approved' | 'pending' = 'approved',
  ) {
    const id = randomUUID(),
      session = token();
    await pool.query(
      `INSERT INTO users(id,email,display_name,role,password_hash,email_verified_at,phone_verified_at,registration_approval_state,active)
       VALUES($1,$2,'Support fixture',$3,'fixture',now(),CASE WHEN $4::boolean THEN now() END,$5,$6)`,
      [id, id + '@example.test', role, verified, approval, active],
    );
    if (active && verified && approval === 'approved') {
      await acceptFixtureDocuments(pool, id);
    }
    await pool.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [
        id,
        role === 'admin' ? staffBearerHash(session) : hash(session),
        hash(token()),
      ],
    );
    return { id, session };
  }
  const { id: staff, session } = await member('admin');
  const second = await member('admin');
  const buyer = await member('buyer');
  await member('admin', false);
  await member('admin', true, false);
  await member('admin', true, true, 'pending');
  const call = (
    path: string,
    body?: unknown,
    admin: boolean | string = false,
  ) =>
    fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(admin
          ? {
              Authorization:
                'Bearer ' + (typeof admin === 'string' ? admin : session),
            }
          : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const inboxPath = 'account/notifications';
  const inbox = async (who: boolean | string, query = '') => {
    const response = await call(inboxPath + query, undefined, who);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get('cache-control') ?? '',
      /private, no-store/,
    );
    return z
      .object({
        items: z.array(
          z.strictObject({
            id: z.string().regex(/^[1-9][0-9]*$/),
            kind: z.literal('support.ticket'),
            ticket_id: z.uuid(),
            read_at: z.iso.datetime().nullable(),
            created_at: z.iso.datetime(),
          }),
        ),
        cursor: z.string().nullable(),
        unreadSupportCount: z.number().int().optional(),
      })
      .parse(await response.json());
  };
  const payload = {
    receipt: randomUUID(),
    topic: 'complaint',
    listingId: randomUUID(),
    message: 'Адрес в карточке расходится с описанием.',
  };
  assert.equal(
    (await call('support/tickets', { ...payload, message: ' ' })).status,
    400,
  );
  assert.equal((await call('support/tickets', payload)).status, 401);
  const complain = (body = payload) =>
    call('support/tickets', body, buyer.session);
  const [submit, concurrent] = await Promise.all([complain(), complain()]);
  assert.equal(concurrent.status, 201);
  assert.equal(submit.status, 201);
  const { id } = reference.parse(await submit.json());
  assert.deepEqual(await concurrent.json(), { id });
  const later = await member('admin');
  assert.deepEqual(await (await complain()).json(), {
    id,
  });
  assert.equal(
    (await complain({ ...payload, message: 'Другое обращение' })).status,
    409,
  );
  const recipients = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM notifications WHERE ticket_id=$1',
    [id],
  );
  assert.deepEqual(
    recipients.rows.map((r) => r.user_id).sort(),
    [staff, second.id].sort(),
  );
  const mine = await inbox(true);
  assert.equal(mine.items.length, 1);
  const own = mine.items[0]!;
  assert.equal(own.ticket_id, id);
  assert.equal(own.read_at, null);
  assert.equal(mine.unreadSupportCount, 1);
  assert.equal((await inbox(later.session)).unreadSupportCount, 0);
  const otherInbox = await inbox(second.session);
  assert.equal(otherInbox.items.length, 1);
  const otherNotice = otherInbox.items[0]!;
  assert.notEqual(own.id, otherNotice.id);
  assert.equal(
    (await call(inboxPath + '/' + otherNotice.id + '/read', {}, true)).status,
    404,
  );
  assert.equal(
    (await call(inboxPath + '/' + own.id + '/read', {}, buyer.session)).status,
    404,
  );
  assert.deepEqual(await inbox(buyer.session), { items: [], cursor: null });
  assert.equal((await call('admin/support/' + id)).status, 401);
  assert.equal(
    (await call('admin/support/' + id, undefined, buyer.session)).status,
    403,
  );
  assert.equal(
    (await call('admin/support/' + randomUUID(), undefined, true)).status,
    404,
  );
  assert.equal(
    (await call('admin/support/not-a-uuid', undefined, true)).status,
    400,
  );
  // A valid personal session cannot read or mark a former administrator's support entries.
  await pool.query("UPDATE users SET role='buyer' WHERE id=$1", [second.id]);
  assert.deepEqual(await inbox(second.session), { items: [], cursor: null });
  assert.equal(
    (await call(inboxPath + '/' + otherNotice.id + '/read', {}, second.session))
      .status,
    404,
  );
  assert.equal(
    (await call('admin/support/' + id, undefined, second.session)).status,
    403,
  );
  assert.equal(
    (
      await pool.query('SELECT read_at FROM notifications WHERE id=$1', [
        otherNotice.id,
      ])
    ).rows[0].read_at,
    null,
  );
  const status = 'support/tickets/status';
  assert.equal((await call(status, { receipt: randomUUID() })).status, 404);
  const statusResponse = await call(status, { receipt: payload.receipt });
  assert.match(statusResponse.headers.get('cache-control') ?? '', /no-store/);
  const row = ticket.parse(await statusResponse.json());
  const adminDetail = await call('admin/support/' + id, undefined, true);
  assert.equal(adminDetail.status, 200);
  assert.match(adminDetail.headers.get('cache-control') ?? '', /no-store/);
  const author = { displayName: 'Support fixture', role: 'buyer' };
  assert.ok(!('author' in row));
  assert.deepEqual(await adminDetail.json(), { ...row, author });
  assert.equal(row.listingId, payload.listingId);
  assert.equal(row.reply, null);
  assert.ok(!('receipt_hash' in row));
  assert.equal((await call('admin/support')).status, 401);
  const question = {
    receipt: randomUUID(),
    topic: 'xml',
    message: 'Почему источник ещё на проверке?',
  };
  const other = reference.parse(
    await (await call('support/tickets', question)).json(),
  );
  assert.deepEqual(
    queue
      .parse(
        await (await call('admin/support?topic=xml', undefined, true)).json(),
      )
      .items.map((r: { id: string }) => r.id),
    [other.id],
  );
  const newest = await inbox(true, '?limit=1');
  assert.equal(newest.unreadSupportCount, 2);
  assert.equal(newest.items[0]?.ticket_id, other.id);
  const older = await inbox(true, '?limit=1&cursor=' + newest.cursor);
  assert.equal(older.items[0]?.ticket_id, id);
  assert.equal(
    (await call(inboxPath + '/' + own.id + '/read', {}, true)).status,
    201,
  );
  assert.equal(
    (await call(inboxPath + '/' + own.id + '/read', {}, true)).status,
    201,
  );
  const read = await inbox(true);
  assert.equal(read.unreadSupportCount, 1);
  assert.ok(read.items.find((item) => item.id === own.id)?.read_at);
  const reply = { reply: 'Адрес передан на проверку модератору.' };
  const answer = 'admin/support/' + id + '/reply';
  assert.equal((await call(answer, reply)).status, 401);
  assert.equal((await call(answer, reply, true)).status, 201);
  assert.equal((await call(answer, reply, true)).status, 201);
  assert.equal(
    (await call(answer, { reply: 'Изменённый ответ' }, true)).status,
    409,
  );
  const answered = ticket.parse(
    await (await call(status, { receipt: payload.receipt })).json(),
  );
  assert.deepEqual(
    await (await call('admin/support/' + id, undefined, true)).json(),
    { ...answered, author },
  );
  assert.equal(answered.reply, reply.reply);
  assert.ok(answered.repliedAt);
  assert.equal(
    queue.parse(
      await (
        await call('admin/support?topic=complaint', undefined, true)
      ).json(),
    ).items.length,
    0,
  );
  assert.equal(
    ticket.parse(
      await (await call(status, { receipt: question.receipt })).json(),
    ).reply,
    null,
  );
  const stored = await pool.query(
    'SELECT receipt_hash,replied_by FROM support_tickets WHERE id=$1',
    [id],
  );
  assert.equal(stored.rows[0].receipt_hash, hash(payload.receipt));
  assert.equal(stored.rows[0].replied_by, staff);
  const guestReply = { reply: 'Источник принят на проверку.' };
  assert.equal(
    (await call('admin/support/' + other.id + '/reply', guestReply, true))
      .status,
    201,
  );
  const guestView = ticket.parse(
    await (await call(status, { receipt: question.receipt })).json(),
  );
  assert.equal(guestView.reply, guestReply.reply);
  assert.ok(!('author' in guestView));

  const complaints = await member('buyer');
  const chat = await member('buyer');
  const reviewer = await member('buyer');
  await pool.query(
    `INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES
      ($1,'support.complaints',$4),($2,'support.chat',$4),($3,'moderation.photo',$4)`,
    [complaints.id, chat.id, reviewer.id, staff],
  );
  const desk = 'admin/support?view=desk';
  for (const employee of [complaints, chat, reviewer]) {
    assert.equal((await call(desk, undefined, employee.session)).status, 403);
    employee.session = await freshStaffBearer(pool, employee.id);
  }
  const complaintPath = 'admin/support/' + id;
  const chatPath = 'admin/support/' + other.id;
  assert.equal((await call(desk, undefined, reviewer.session)).status, 403);
  const history = z.object({
    items: z.array(
      reference.extend({ listing: z.null(), reply: z.string().nullable() }),
    ),
    nextCursor: z.uuid().nullable(),
  });
  const page = async (session: string, cursor = '') => {
    const response = await call(desk + cursor, undefined, session);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get('cache-control') ?? '',
      /private, no-store/,
    );
    return history.parse(await response.json());
  };
  assert.deepEqual((await page(complaints.session)).items, [
    { id, listing: null, reply: reply.reply },
  ]);
  assert.deepEqual((await page(chat.session)).items, [
    { id: other.id, listing: null, reply: guestReply.reply },
  ]);
  assert.equal((await page(session)).items.length, 2);
  for (const [member, own, denied, deniedTopic] of [
    [complaints, complaintPath, chatPath, 'xml'],
    [chat, chatPath, complaintPath, 'complaint'],
  ] as const) {
    assert.equal((await call(own, undefined, member.session)).status, 200);
    assert.equal((await call(denied, undefined, member.session)).status, 404);
    assert.equal(
      (await call(denied + '/reply', reply, member.session)).status,
      404,
    );
    assert.equal(
      (await call(desk + '&topic=' + deniedTopic, undefined, member.session))
        .status,
      403,
    );
  }
  // Both complaint topics are protected. A cursor from a different scope must
  // not grant a position within the other moderator's queue.
  const ownerTicket = reference.parse(
    await (
      await call(
        'support/tickets',
        {
          receipt: randomUUID(),
          topic: 'ownership',
          message: 'Жалоба от владельца',
        },
        buyer.session,
      )
    ).json(),
  );
  const guestTicket = reference.parse(
    await (
      await call('support/tickets', {
        ...question,
        receipt: randomUUID(),
      })
    ).json(),
  );
  assert.equal(
    (await page(chat.session, '&after=' + ownerTicket.id)).items.length,
    0,
  );
  for (const [member, own, denied] of [
    [complaints, ownerTicket, guestTicket],
    [chat, guestTicket, ownerTicket],
  ] as const) {
    const pending = await call('admin/support', undefined, member.session);
    assert.deepEqual(queue.parse(await pending.json()).items, [own]);
    const forbidden = await call(
      'admin/support/' + denied.id + '/reply',
      reply,
      member.session,
    );
    assert.equal(forbidden.status, 404);
    const result = await call(
      'admin/support/' + own.id + '/reply',
      reply,
      member.session,
    );
    assert.equal(result.status, 201);
    const saved = await pool.query(
      'SELECT replied_by FROM support_tickets WHERE id=$1',
      [own.id],
    );
    assert.equal(saved.rows[0].replied_by, member.id);
  }
  await pool.query(
    `INSERT INTO support_tickets(receipt_hash,topic,message)
     SELECT gen_random_uuid()::text, 'photos','Фото ' || n FROM generate_series(1,26) n`,
  );
  const first = await page(chat.session);
  assert.equal(first.items.length, 25);
  assert.ok(first.nextCursor);
  const last = await page(chat.session, '&after=' + first.nextCursor);
  assert.equal(last.nextCursor, null);
  assert.equal(last.items.length, 3);
  assert.equal(
    new Set([...first.items, ...last.items].map((t) => t.id)).size,
    28,
  );
  assert.equal((await page(complaints.session)).items.length, 2);
  await pool.query('DELETE FROM staff_permission_grants WHERE user_id=$1', [
    chat.id,
  ]);
  assert.equal((await call(desk, undefined, chat.session)).status, 403);
  assert.equal(
    (await call(chatPath + '/reply', guestReply, chat.session)).status,
    403,
  );

  const oldRequired = process.env.STAFF_TOTP_REQUIRED;
  const oldKey = process.env.STAFF_TOTP_ENCRYPTION_KEY;
  try {
    process.env.STAFF_TOTP_REQUIRED = 'true';
    process.env.STAFF_TOTP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    assert.deepEqual(await inbox(true), { items: [], cursor: null });
    assert.equal(
      (await call(inboxPath + '/' + own.id + '/read', {}, true)).status,
      404,
    );
    assert.equal(
      (await call('admin/support/' + id, undefined, true)).status,
      403,
    );
    assert.equal((await call(desk, undefined, complaints.session)).status, 403);
  } finally {
    if (oldRequired === undefined) delete process.env.STAFF_TOTP_REQUIRED;
    else process.env.STAFF_TOTP_REQUIRED = oldRequired;
    if (oldKey === undefined) delete process.env.STAFF_TOTP_ENCRYPTION_KEY;
    else process.env.STAFF_TOTP_ENCRYPTION_KEY = oldKey;
  }

  const retryable = {
    receipt: randomUUID(),
    topic: 'other' as const,
    message: 'Проверка транзакции',
  };
  const tickets = app.get(SupportTickets);
  await pool.query(
    "ALTER TABLE notifications ADD CONSTRAINT fixture_support_failure CHECK(kind <> 'support.ticket') NOT VALID",
  );
  try {
    await assert.rejects(tickets.submit(retryable), /fixture_support_failure/);
    assert.equal(
      (
        await pool.query(
          'SELECT id FROM support_tickets WHERE receipt_hash=$1',
          [hash(retryable.receipt)],
        )
      ).rowCount,
      0,
    );
  } finally {
    await pool.query(
      'ALTER TABLE notifications DROP CONSTRAINT fixture_support_failure',
    );
  }
  const retry = await tickets.submit(retryable);
  assert.equal(
    (
      await pool.query('SELECT id FROM notifications WHERE ticket_id=$1', [
        retry.id,
      ])
    ).rowCount,
    2,
  );
});
