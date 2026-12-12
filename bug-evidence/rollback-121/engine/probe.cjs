const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');

const origin = 'http://127.0.0.1:44170';
const api = 'http://127.0.0.1:44171';
const [phase, fixture] = process.argv.slice(2);
assert.ok(['before','after'].includes(phase));
const responses = [];

async function request(base,path,status,options={}) {
  assert.ok(path.startsWith('/') && !path.startsWith('//'));
  const reply=await fetch(base+path,{redirect:'manual',signal:AbortSignal.timeout(12000),...options});
  responses.push({method:options.method??'GET',path,status:reply.status});
  assert.equal(reply.status,status,`${options.method??'GET'} ${path}`);
  return reply;
}

function post(body,headers={}) {
  return { method:'POST',headers:{ 'content-type':'application/json', origin, ...headers },body:JSON.stringify(body) };
}

async function authenticate(account) {
  assert.match(account.email,/^rollback-(?:buyer|agent|agency)@e2e\.test$/);
  const login=await request(api,'/v1/auth/login',201,post(account));
  const cookie=login.headers.getSetCookie().map((entry)=>entry.split(';',1)[0]).join('; ');
  assert.match(cookie,/raui_session=/);
  const csrf=await (await request(api,'/v1/auth/csrf',200,{headers:{cookie,origin}})).json();
  assert.ok(csrf.csrfToken);
  return {cookie,'x-csrf-token':csrf.csrfToken};
}

async function checkOldDraftEditor(data) {
  const headers=await authenticate(data.accounts.agency);
  const id=data.listings.agency.draft;
  const before=await (await request(api,`/v1/listings/${id}`,200,{headers})).json();
  assert.equal(before.id,id);
  assert.equal(before.organization_id,data.companies.agency);
  assert.equal(before.status,'draft');
  const propertyPath=`/v1/properties/${before.property_id}`;
  const property=await (await request(api,propertyPath,200,{headers})).json();
  assert.equal(property.attributes.accessible_building_entrance,true);
  const description='Синтетическое сохранение черновика с помощью API предыдущего выпуска.';
  const price=Number(before.price)+5000;
  await request(api,`/v1/listings/${id}`,200,{...post({version:before.version,description,price},headers),method:'PATCH'});
  const after=await (await request(api,`/v1/listings/${id}`,200,{headers})).json();
  const afterProperty=await (await request(api,propertyPath,200,{headers})).json();
  assert.equal(after.id,before.id);
  assert.equal(after.organization_id,before.organization_id);
  assert.equal(after.property_id,before.property_id);
  assert.equal(after.seller_id,before.seller_id);
  assert.equal(after.status,before.status);
  assert.equal(after.version,before.version+1);
  assert.equal(after.description,description);
  assert.equal(Number(after.price),price);
  assert.deepEqual(afterProperty,property);
  return {id,organizationId:after.organization_id,propertyId:after.property_id,version:after.version,price,attributes:afterProperty.attributes};
}

async function main() {
  const data=JSON.parse(await readFile(fixture,'utf8'));
  const listingId=data.listings.owner.published;
  const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
  for (const id of [listingId,data.profile,data.certificates.public,data.certificates.private]) assert.match(id,uuid);
  await request(api,'/health/ready',200);
  await request(origin,'/health',200);
  const home=await (await request(origin,'/',200)).text();
  assert.match(home,/raui-logo\.png/);
  assert.match(home,/rel="icon"/);
  await request(origin,'/favicon.ico',200);
  const listing=await (await request(api,`/v1/listings/${listingId}/public`,200)).json();
  assert.equal(listing.id,listingId);
  assert.equal(listing.media.filter(({kind})=>kind==='photo').length,5);
  await request(origin,`/listings/${listingId}`,200);
  await request(api,`/v1/search/professionals/${data.profile}/certificates/${data.certificates.public}`,200);
  await request(api,`/v1/search/professionals/${data.profile}/certificates/${data.certificates.private}`,404);
  const search=await (await request(api,'/v1/search',201,post({limit:20,dealType:'sale',category:'apartment',attributes:{area:{min:54,max:54}}}))).json();
  assert.ok(search.items.some(({id})=>id===listingId),'Indexed fixture absent from search');

  // Each phase uses a different synthetic account for an actual fresh old-API insert.
  const favoriteUser=await authenticate(data.accounts[phase==='before'?'buyer':'agent']);
  await request(api,'/v1/account/collections/favorite',201,post({listingId},favoriteUser));
  const eventId=randomUUID();
  await request(api,'/v1/analytics/public-events',201,post({schemaVersion:1,listingId,kind:'view',eventId}));
  const draft=phase==='after'?await checkOldDraftEditor(data):undefined;
  process.stdout.write(JSON.stringify({phase,listingId,eventId,photoIds:listing.media.map(({id})=>id),responses,...(draft&&{draft})},null,2));
}

main().catch((error)=>{ console.error(error.message);process.exitCode=1; });
