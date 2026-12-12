const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { createRequire } = require('node:module');

const api = createRequire('/app/apps/api/package.json');
const { Pool } = api('pg');
const { hash, passwordHash } = api('./dist/common/security.js');
const { registrationDocumentVersions, recordRegistrationAcceptance } = api('./dist/modules/auth/registration-acceptance.js');
const { migrate } = api('./dist/modules/database/migrate.js');
const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.pathname, '/rollback_121');
assert.equal(database.username, 'rollback_owner');
assert.equal(process.env.DEPLOYMENT_ENV, 'staging');
const pool = new Pool({ connectionString: database.toString(), max: 1 });
const storage = process.env.LOCAL_PRIVATE_DIR;
assert.equal(storage, '/qa-state/private');

async function seed(sql) {
  const accounts = {};
  const people = {};
  for (const [key, role, number] of [
    ['owner', 'owner', 1], ['agent', 'agent', 2], ['buyer', 'buyer', 3],
    ['staff', 'admin', 4], ['agency', 'agency', 5], ['developer', 'developer', 6],
  ]) {
    const email = `rollback-${key}@e2e.test`;
    const password = `QA-${randomBytes(18).toString('base64url')}!9`;
    const id = randomUUID();
    await sql.query(`INSERT INTO users (id,email,password_hash,display_name,role,
      email_verified_at,phone_verified_at,phone,registration_approval_state)
      VALUES ($1,$2,$3,$4,$5,now(),now(),$6,'approved')`,
    [id, email, await passwordHash(password), `Тест отката ${key}`, role, `+7000000070${number}`]);
    await recordRegistrationAcceptance(sql, id, {
      ...registrationDocumentVersions,
      termsAccepted: true,
      privacyAcknowledged: true,
    });
    accounts[key] = { email, password };
    people[key] = id;
  }

  const companies = {};
  for (const role of ['agency', 'developer']) {
    const id = randomUUID();
    await sql.query('INSERT INTO organizations (id,kind,name,created_by) VALUES ($1,$2,$3,$4)',
      [id, role, `Тестовая компания ${role}`, people[role]]);
    await sql.query("INSERT INTO memberships (organization_id,user_id,role) VALUES ($1,$2,'owner')",
      [id, people[role]]);
    companies[role] = id;
  }

  const address = randomUUID();
  await sql.query(`INSERT INTO addresses (id,formatted,region_code,locality,point)
    VALUES ($1,'Москва, Тестовый проезд, 121','moscow','Москва',ST_SetSRID(ST_MakePoint(37.61,55.75),4326))`, [address]);
  const listings = { public:{} };
  const attachments = [];
  const standardAttributes = { area:54, rooms:2, kitchen_area:10 };
  async function createListing({seller, title, status='published', organization=null, category='apartment', deal='sale', attributes=standardAttributes, photoCount=1}) {
    const property = randomUUID();
    const source = randomUUID();
    const id = randomUUID();
    const description = 'Синтетическое объявление для проверки чтения после обновления схемы.';
    await sql.query(`INSERT INTO properties (id,created_by,category_code,address_id,attributes,organization_id)
      VALUES ($1,$2,$3,$4,$5,$6)`, [property,people[seller],category,address,JSON.stringify(attributes),organization]);
    await sql.query('INSERT INTO listing_sources (id,kind,organization_id) VALUES ($1,$2,$3)',[source,organization?'agency':'direct',organization]);
    await sql.query(`INSERT INTO listings (id,property_id,source_id,seller_id,deal_type,title,description,price,status,published_at,organization_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $9='published' THEN now() END,$10)`,
    [id,property,source,people[seller],deal,title,description,deal==='sale'?6500000:45000,status,organization]);
    attachments.push({listing:id,seller:people[seller],photoCount});
    return id;
  }

  for (const key of ['owner', 'agent']) {
    listings[key] = {};
    for (const status of ['published', 'draft']) {
      listings[key][status] = await createListing({seller:key,title:`Тестовая квартира отката ${key} ${status}`,status,photoCount:5});
    }
  }
  for (const [key, category, deal, title, attributes] of [
    ['rent','apartment','long_rent','Квартира в аренду',standardAttributes],
    ['room','room','sale','Комната',{area:24,rooms:1,kitchen_area:9}],
    ['country','house','sale','Загородный дом',{area:124,land_area:10,rooms:4}],
    ['land','land','sale','Земельный участок',{area:12,land_area:12}],
    ['newBuild','new_build','sale','Квартира в новостройке',standardAttributes],
    ['office','commercial','sale','Офис',{area:80,commercial_property_type:'Офис'}],
    ['parking','parking','sale','Машино-место',{area:15,parking:'Подземная'}],
  ]) {
    listings.public[key] = await createListing({seller:'owner',title:`Тест отката · ${title}`,category,deal,attributes});
  }
  listings.agency = { published:[] };
  for (const number of [1,2]) {
    listings.agency.published.push(await createListing({seller:'agency',title:`Тестовая квартира агентства ${number}`,organization:companies.agency}));
  }
  listings.agency.draft = await createListing({seller:'agency',title:'Тестовый черновик агентства для старого API',organization:companies.agency,status:'draft',photoCount:5});

  const photos = [];
  const sharp = api('sharp');
  await mkdir(join(storage,'objects','rollback-121'), { recursive:true });
  const backgrounds = ['#46788c','#847255','#af674b','#476943','#b09b52'];
  const photoBytes = await Promise.all(backgrounds.map((background)=>sharp({create:{width:720,height:480,channels:3,background}}).webp().toBuffer()));
  for (const {listing,seller,photoCount} of attachments) {
    for (let position=0;position<photoCount;position++) {
      const photo = randomUUID();
      const key = `rollback-121/${photo}.webp`;
      await writeFile(join(storage,'objects',key),photoBytes[position],{flag:'wx'});
      const variants = JSON.stringify(Object.fromEntries(['thumb','small','large'].map((name)=>[name,{key,mime:'image/webp',width:720,height:480}])));
      await sql.query(`INSERT INTO media (id,listing_id,uploaded_by,kind,original_key,mime,state,variants,manual_photo_position)
        VALUES ($1,$2,$3,'photo',$4,'image/webp','ready',$5,$6)`,[photo,listing,seller,key,variants,position+1]);
      photos.push(photo);
    }
  }

  const profile = randomUUID();
  await sql.query(`INSERT INTO public_professional_profiles (id,agent_id,display_name,published_at,services,experience_years,show_rating)
    VALUES ($1,$2,'Тестовый риелтор отката',now(),ARRAY['rent'],9,false)`,[profile,people.agent]);
  await sql.query("INSERT INTO public_professional_regions (profile_id,region_code) VALUES ($1,'moscow')",[profile]);
  const agencyProfile=randomUUID();
  await sql.query(`INSERT INTO public_professional_profiles (id,agency_id,display_name,published_at,services,show_rating)
    VALUES ($1,$2,'Тестовое агентство отката',now(),ARRAY['rent'],false)`,[agencyProfile,companies.agency]);
  await sql.query("INSERT INTO public_professional_regions (profile_id,region_code) VALUES ($1,'moscow')",[agencyProfile]);

  const receipt = randomUUID();
  await sql.query(`INSERT INTO support_tickets (receipt_hash,topic,message,reply,replied_at,replied_by)
    VALUES ($1,'other','Синтетическое обращение для проверки статуса после отката.',
      'Проверка отката: обращение обработано.',now(),$2)`,[hash(receipt),people.staff]);
  await mkdir(join(storage,'objects','profile-certificates'),{recursive:true});
  const certificates = {};
  for (const [status,published,color] of [['public',true,'#437363'],['private',false,'#d78983']]) {
    const id = randomUUID();
    const key = `profile-certificates/${id}.webp`;
    await writeFile(join(storage,'objects',key),await sharp({create:{width:480,height:320,channels:3,background:color}}).webp().toBuffer(),{flag:'wx'});
    await sql.query(`INSERT INTO professional_certificates (id,profile_id,published,media_type,title,object_key)
      VALUES ($1,$2,$3,'image/webp',$4,$5)`,[id,profile,published,`Синтетический документ ${status}`,key]);
    certificates[status]=id;
  }
  const routes = {
    'PUB-PROFILE-AGENT': `/professionals/${profile}?region=moscow`,
    'PUB-PROFILE-AGENCY': `/professionals/${agencyProfile}?region=moscow`,
    'support-status': `/support/status#${receipt}`,
  };
  return { accounts, routes, listings, companies, profile, certificates, photos };
}

async function main() {
  if (process.argv[2] === 'migrate') {
    assert.equal(process.argv[3], '/qa-migrations');
    await migrate(pool, process.argv[3]);
    return;
  }
  if (process.argv[2] === 'prepare-draft-121') {
    const fixture=JSON.parse(await readFile('/dev/stdin','utf8'));
    const listingId=fixture.listings.agency.draft;
    const orgId=fixture.companies.agency;
    const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
    assert.match(listingId,uuid);
    assert.match(orgId,uuid);
    const result=await pool.query(`UPDATE properties p
      SET attributes=p.attributes||'{"accessible_building_entrance":true}'::jsonb
      FROM listings l JOIN users u ON u.id=l.seller_id
      WHERE p.id=l.property_id AND l.id=$1 AND l.organization_id=$2 AND p.organization_id=$2
        AND l.status='draft' AND u.email='rollback-agency@e2e.test'
        AND (SELECT count(*) FROM schema_migrations)=121
        AND EXISTS(SELECT 1 FROM attribute_definitions WHERE category_code=p.category_code AND code='accessible_building_entrance')
      RETURNING p.id,p.organization_id,p.attributes`,[listingId,orgId]);
    assert.equal(result.rowCount,1);
    console.log(JSON.stringify({listingId,...result.rows[0]}));
    return;
  }
  assert.equal(process.argv[2], 'seed');
  const sql = await pool.connect();
  try {
    await sql.query('BEGIN');
    const version = await sql.query('SELECT count(*)::int AS count FROM schema_migrations');
    assert.equal(version.rows[0].count,108);
    const fixture = await seed(sql);
    await sql.query('COMMIT');
    process.stdout.write(JSON.stringify(fixture));
  } catch (error) {
    await sql.query('ROLLBACK');
    throw error;
  } finally { sql.release(); }
}

main().catch((error) => { console.error('Synthetic database operation failed',error.code ?? '',error.message); process.exitCode = 1; })
  .finally(() => pool.end());
