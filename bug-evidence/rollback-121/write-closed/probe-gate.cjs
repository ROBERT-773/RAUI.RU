const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const http = require('node:http');
const { join } = require('node:path');

const [mode, output] = process.argv.slice(2);
const direct = 'http://127.0.0.1:44171';
const origin = 'http://127.0.0.1:44170';
const responses = [];

async function authenticate(account) {
  assert.match(account.email, /^rollback-(?:owner|buyer|agent|agency)@e2e\.test$/);
  const login = await fetch(`${direct}/v1/auth/login`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(account),
  });
  assert.equal(login.status, 201);
  const cookie = login.headers.getSetCookie().map((entry) => entry.split(';', 1)[0]).join('; ');
  const csrf = await fetch(`${direct}/v1/auth/csrf`, { headers: { cookie, origin } });
  assert.equal(csrf.status, 200);
  return { cookie, 'x-csrf-token': (await csrf.json()).csrfToken };
}

async function deny(host, route, { method = 'GET', body, authorization, json = false, port = 44172 } = {}) {
  const headers = { host };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (authorization) Object.assign(headers, authorization, { origin });
  const response = await new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port, path: route, method, headers, signal: AbortSignal.timeout(10000) }, (reply) => {
      let payload = '';
      reply.setEncoding('utf8');
      reply.on('data', (chunk) => { payload += chunk; });
      reply.on('error', reject);
      reply.on('end', () => resolve({ status: reply.statusCode, headers: reply.headers, payload }));
    });
    request.on('error', reject);
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
  assert.equal(response.status, 503, `${host} ${method} ${route}, response includes gate header: ${Boolean(response.headers['retry-after'])}`);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['retry-after'], '120');
  assert.match(response.headers['content-type'], json ? /^application\/json/ : /^text\/html/);
  if (method !== 'HEAD') {
    if (json) assert.equal(JSON.parse(response.payload).code, 'maintenance');
    else assert.match(response.payload, /Сайт временно недоступен/);
  }
  responses.push({ host, port, route, method, status: response.status });
}

async function main() {
  assert.ok(['gate', 'full'].includes(mode));
  const hosts = ['raui.ru', 'www.raui.ru'];
  for (const host of hosts) {
    await deny(host, '/account/listings');
    await deny(host, '/account/listings', { port: 44173 });
  }
  if (mode === 'full') {
    const data = JSON.parse(await readFile(join(output, 'browser-fixture.json'), 'utf8'));
    const authorization = await authenticate(data.accounts.agency);
    const buyer = await authenticate(data.accounts.buyer);
    const draftId = data.listings.agency.draft;
    const listingId = data.listings.owner.published;
    const before = await fetch(`${direct}/v1/listings/${draftId}`, { headers: authorization });
    assert.equal(before.status, 200);
    const draft = await before.json();
    for (const host of hosts) {
      await deny(host, '/');
      await deny(host, '/favicon.ico', { method: 'HEAD' });
      await deny(host, '/account/publication', { method: 'POST', body: { draftId }, authorization });
      await deny(host, '/api/v1/listings', { method: 'POST', body: { property: {} }, authorization, json: true });
      await deny(host, `/api/v1/listings/${draftId}`, {
        method: 'PATCH', body: { version: draft.version, price: Number(draft.price) + 5000 }, authorization, json: true,
      });
      await deny(host, `/v1/listings/${draftId}`, {
        method: 'PATCH', body: { version: draft.version, price: Number(draft.price) + 5000 }, authorization, json: true,
      });
      await deny(host, '/api/v1/account/collections/favorite', { method: 'POST', body: { listingId }, authorization: buyer, json: true });
      await deny(host, '/v1/analytics/public-events', {
        method: 'POST', body: { schemaVersion: 1, listingId, kind: 'view', eventId: randomUUID() }, json: true,
      });
      await deny(host, '/api/v1/integrations/xml', { method: 'POST', body: { feed: 'synthetic-only' }, json: true });
      await deny(host, '/v1/webhooks/payment', { method: 'POST', body: { id: 'synthetic-only' }, json: true });
      await deny(host, '/api/v1/search', { method: 'POST', body: { limit: 1 }, json: true });
      await deny(host, `/api/v1/listings/${draftId}`, {
        method: 'PATCH', body: { version: draft.version, price: Number(draft.price) + 5000 }, authorization, json: true, port: 44173,
      });
    }
    const after = await fetch(`${direct}/v1/listings/${draftId}`, { headers: authorization });
    assert.equal(after.status, 200);
    const unchanged = await after.json();
    assert.equal(unchanged.version, draft.version);
    assert.equal(unchanged.price, draft.price);
    assert.equal(unchanged.status, draft.status);
  }
  process.stdout.write(JSON.stringify(responses, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
