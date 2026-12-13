import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { signIdentity } from '@raui/config/ingress';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, passwordHash, token } from './common/security';
import { SessionLoginCleanup } from './modules/auth/session-login';
import { migrate } from './modules/database/migrate';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

test('private last login and revocation of every session for one account', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await migrate(pool);
  const proxyKey = token();
  process.env.PROXY_IDENTITY_SECRET = proxyKey;
  process.env.TRUSTED_PROXY_PEERS = '127.0.0.1';
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  configure(app);
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/v1/auth/';
    const password = token();
    const encoded = await passwordHash(password);
    async function account() {
      const id = randomUUID();
      const email = id + '@example.test';
      const secret = token();
      await pool.query(
        "INSERT INTO users(id,email,password_hash,display_name,role) VALUES($1,$2,$3,'Security fixture','owner')",
        [id, email, encoded],
      );
      await acceptFixtureDocuments(pool, id);
      // A session which predates the new fields must remain usable.
      await pool.query(
        "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at,created_at) VALUES($1,$2,$3,now()+interval '1 day',now()-interval '1 day')",
        [id, hash(secret), hash(token())],
      );
      return { id, email, cookie: 'raui_session=' + secret };
    }
    const owner = await account();
    const other = await account();
    const last = (cookie?: string) =>
      fetch(base + 'last-login', { headers: cookie ? { Cookie: cookie } : {} });
    const login = async (agent: string, ip?: string) => {
      const response = await fetch(base + 'login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': agent,
          'X-Forwarded-For': '192.0.2.90',
          ...(ip ? signIdentity('POST', '/v1/auth/login', ip, proxyKey) : {}),
        },
        body: JSON.stringify({ email: owner.email, password }),
      });
      assert.equal(response.status, 201);
      const data = (await response.json()) as { csrfToken: string };
      return {
        cookie: response.headers.get('set-cookie')!.split(';')[0]!,
        csrf: data.csrfToken,
      };
    };

    await t.test('legacy sessions have no inferred IP or device', async () => {
      assert.equal((await last()).status, 401);
      const response = await last(owner.cookie);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control')!, /no-store/);
      const row = (await response.json()) as { created_at: string };
      assert.ok(Number.isFinite(Date.parse(row.created_at)));
      assert.deepEqual(row, {
        created_at: row.created_at,
        current: true,
        device: null,
        ip: null,
      });
    });

    const first = await login('Mozilla/5.0 (Windows NT 10.0) Chrome/133.0.0.0');
    await t.test(
      'read requests never replace the device or trusted login IP',
      async () => {
        const row = (await (await last(first.cookie)).json()) as {
          created_at: string;
        };
        assert.deepEqual(row, {
          created_at: row.created_at,
          current: true,
          device: 'Компьютер Windows · Chrome',
          ip: '127.0.0.1',
        });
        assert.deepEqual(await (await last(owner.cookie)).json(), {
          ...row,
          current: false,
        });
        const stranger = (await (await last(other.cookie)).json()) as {
          device: string | null;
          ip: string | null;
        };
        assert.equal(stranger.device, null);
        assert.equal(stranger.ip, null);
      },
    );

    const second = await login(
      'Mozilla/5.0 (Linux; Android 15; private-model) Chrome/133.0 Mobile Safari/537.36',
      '2001:db8::17',
    );
    await t.test(
      'stores only the coarse device name and trusted IPv6 address',
      async () => {
        const row = (await (await last(first.cookie)).json()) as {
          created_at: string;
        };
        assert.deepEqual(row, {
          created_at: row.created_at,
          current: false,
          device: 'Телефон Android · Chrome',
          ip: '2001:db8::17',
        });
        assert.deepEqual(await (await last(second.cookie)).json(), {
          ...row,
          current: true,
        });
      },
    );

    await t.test(
      'expired sessions lose all login hints and cannot be queried',
      async () => {
        const id = randomUUID();
        await pool.query(
          `INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at,login_ip,login_device)
        VALUES($1,$2,$3,$4,now()-interval '1 minute','192.0.2.1','Компьютер')`,
          [id, owner.id, hash(token()), hash(token())],
        );
        await app.get(SessionLoginCleanup).clearExpired();
        const result = await pool.query(
          'SELECT login_ip,login_device FROM sessions WHERE id=$1',
          [id],
        );
        assert.deepEqual(result.rows, [{ login_ip: null, login_device: null }]);
        assert.equal(
          ((await (await last(second.cookie)).json()) as { current: boolean })
            .current,
          true,
        );
      },
    );

    await t.test(
      'logout-all checks the requesting session CSRF and only revokes this user',
      async () => {
        const logout = (csrf?: string, origin = process.env.WEB_ORIGIN!) =>
          fetch(base + 'logout-all', {
            method: 'POST',
            headers: {
              Cookie: first.cookie,
              Origin: origin,
              ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
            },
          });
        assert.equal((await logout()).status, 403);
        assert.equal((await logout(second.csrf)).status, 403);
        assert.equal(
          (await logout(first.csrf, 'https://different.example')).status,
          403,
        );
        assert.equal((await last(first.cookie)).status, 200);
        const done = await logout(first.csrf);
        assert.equal(done.status, 201);
        assert.deepEqual(await done.json(), { ok: true });
        assert.match(done.headers.get('set-cookie')!, /raui_session=;/);
        for (const cookie of [owner.cookie, first.cookie, second.cookie])
          assert.equal((await last(cookie)).status, 401);
        assert.equal((await last(other.cookie)).status, 200);
        const saved = await pool.query(
          'SELECT id FROM sessions WHERE user_id=$1 AND (login_ip IS NOT NULL OR login_device IS NOT NULL OR revoked_at IS NULL)',
          [owner.id],
        );
        assert.equal(saved.rowCount, 0);
      },
    );
  } finally {
    await app.close();
    await pool.end();
  }
});
