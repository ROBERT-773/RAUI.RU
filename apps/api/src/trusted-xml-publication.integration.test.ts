import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';
import { Pool } from 'pg';
import sharp from 'sharp';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { type Actor, hash } from './common/security';
import { Database } from './modules/database/database';
import { migrate } from './modules/database/migrate';
import { Listings } from './modules/listings/listings';
import { readLastPublicPriceSnapshot } from './modules/listings/public-price-history';
import { ObjectStorage } from './modules/media/storage';
import { watermarkDirectory } from './modules/media/listing-watermark';
import { Search } from './modules/search/search';
import { Organizations } from './modules/organizations/organizations';
import { FeedFetcher } from './modules/professional/feed-fetch';
import { FeedPhotos } from './modules/professional/feed-photos';
import { FeedPhotoFetcher } from './modules/professional/feed-photos-fetch';
import { ProfessionalFeeds } from './modules/professional/feeds';
import { ProfessionalImports } from './modules/professional/imports';
import { TrustedFeedSources } from './modules/professional/trusted-feed-sources';

const feedUrl = 'https://delivery.example.test/cian.xml';
const replacementUrl = 'https://delivery.example.test/replacement.xml';
const photoUrl = 'https://delivery.example.test/photo.png';
const planUrl = 'https://delivery.example.test/plan.png';
const secondPhotoUrl = 'https://delivery.example.test/second-photo.png';
const yandexGallery = `<image>${photoUrl}</image><image>${secondPhotoUrl}</image>`;
const description = 'Просторная квартира на Московской улице.';

function yandexOffer(reference: string, address: string, gallery: string) {
  return `<offer internal-id="${reference}">
    <type>продажа</type><category>квартира</category><new-flat>да</new-flat><description>${description}</description>
    <location><locality-name>Омск</locality-name><address>${address}</address><latitude>55.0</latitude><longitude>73.4</longitude></location>
    <area><value>55</value><unit>кв. м</unit></area><kitchen-space><value>10</value></kitchen-space>
    <rooms>2</rooms><price><value>9500000</value><currency>RUB</currency></price>${gallery}</offer>`;
}
function yandexFeed(...offers: string[]) {
  return `<realty-feed xmlns="http://webmaster.yandex.ru/schemas/feed/realty/2010-06">${offers.join('')}</realty-feed>`;
}
const partnerFeeds = {
  yandex: yandexFeed(yandexOffer('Y42', 'Омск, Московская, 2', yandexGallery)),
  avito: `<Ads formatVersion="3" target="Avito.ru"><Ad><Id>A42</Id><Category>Квартиры</Category>
    <OperationType>Продам</OperationType><MarketType>Новостройка</MarketType><Description>${description}</Description>
    <City>Казань</City><Address>Казань, Московская, 3</Address><Latitude>55.8</Latitude><Longitude>49.1</Longitude>
    <Square>55</Square><KitchenSpace>10</KitchenSpace><Rooms>2</Rooms><Price>9500000</Price><Images><Image url="${photoUrl}"/></Images>
  </Ad></Ads>`,
  domclick: `<complexes><complex><id>ЖК42</id><name>ЖК Берег</name><address>Пермь, Московская, 4</address>
    <latitude>58.0</latitude><longitude>56.3</longitude><images><image>${photoUrl}</image></images>
    <buildings><building><id>1</id><floors>9</floors><flats><flat><flat_id>42</flat_id><floor>3</floor>
    <area>55</area><kitchen_area>10</kitchen_area><room>2</room><description>${description}</description>
    <price>9500000</price><plans><plan>${planUrl}</plan></plans></flat></flats></building></buildings>
  </complex></complexes>`,
};

function cian(price: number, text = description) {
  return `<Feed><Feed_Version>2</Feed_Version><Object><ExternalId>flat-42</ExternalId>
    <Category>newBuildingFlatSale</Category><Title>Двухкомнатная квартира</Title><Description>${text}</Description>
    <Address>Москва, Московская улица, 1</Address><City>Москва</City><Coordinates><Lat>55.7</Lat><Lng>37.6</Lng></Coordinates>
    <FloorNumber>4</FloorNumber><Building><FloorsCount>9</FloorsCount></Building>
    <FlatRoomsCount>2</FlatRoomsCount><TotalArea>55.3</TotalArea><KitchenArea>10</KitchenArea>
    <BargainTerms><Price>${price}</Price><Currency>rur</Currency></BargainTerms>
    <Photos><PhotoSchema><FullUrl>${photoUrl}</FullUrl><IsDefault>true</IsDefault></PhotoSchema></Photos>
  </Object></Feed>`;
}

function image(color: string) {
  return sharp({
    create: { width: 64, height: 48, channels: 3, background: color },
  })
    .png()
    .toBuffer();
}

test(
  'trusted XML publishes, updates public media and price, replays idempotently, and stops in-flight delivery on revocation',
  { timeout: 90_000 },
  async (t) => {
    assert.match(
      new URL(process.env.TEST_DATABASE_URL!).pathname,
      /^\/raui_test_[a-f0-9]{16}$/,
    );
    assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
    assert.equal(process.env.STORAGE_DRIVER, 'local');
    assert.ok(process.env.LOCAL_PRIVATE_DIR);
    const previousHosts = process.env.FEED_ALLOWED_HOSTS;
    process.env.FEED_ALLOWED_HOSTS = 'delivery.example.test';
    let xml = cian(9_500_000),
      bytes = await image('#334477');
    const planBytes = await image('#aaccff');
    // These 64×48 PNGs keep their original and one WebP shared by all sizes.
    const photoObjectCount = 2;
    const planObjectCount = 2;
    const partnerLinks = new Map<string, string>(
      Object.entries(partnerFeeds).map(([provider, body]) => [
        `https://delivery.example.test/${provider}.xml`,
        body,
      ]),
    );
    let pausePhoto: (() => Promise<void>) | undefined;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FeedFetcher)
      .useValue({
        async fetch(url: string) {
          if (partnerLinks.has(url)) return partnerLinks.get(url)!;
          assert.ok([feedUrl, replacementUrl].includes(url));
          return xml;
        },
      })
      .overrideProvider(FeedPhotoFetcher)
      .useValue({
        async fetch(url: string) {
          if (url === planUrl || url === secondPhotoUrl)
            return { bytes: planBytes, mime: 'image/png' };
          assert.equal(url, photoUrl);
          await pausePhoto?.();
          return { bytes, mime: 'image/png' };
        },
      })
      .compile();
    const app = module.createNestApplication({
      bodyParser: false,
      logger: false,
    });
    configure(app);
    const db = module.get(Database),
      feeds = module.get(ProfessionalFeeds),
      imports = module.get(ProfessionalImports),
      trusted = module.get(TrustedFeedSources),
      listings = module.get(Listings),
      storage = module.get(ObjectStorage);
    let phoneSuffix = 11;
    async function account(
      role: 'admin' | 'agent' | 'agency' | 'developer',
      phone = '+790000000' + ++phoneSuffix,
    ): Promise<Actor> {
      const id = randomUUID(),
        session = randomUUID();
      await db.pool.query(
        "INSERT INTO users(id,role,email,password_hash,display_name,registration_approval_state,email_verified_at,phone_verified_at) VALUES($1,$2,$3,'fixture','XML acceptance','approved',now(),now())",
        [id, role, id + '@example.test'],
      );
      await db.pool.query(
        "INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')",
        [session, id, hash(randomUUID()), hash(randomUUID())],
      );
      if (role !== 'admin') {
        // The primary phone is created by the users trigger, including for
        // the new manager who can take over an existing agency source.
        await db.pool.query(
          "UPDATE users SET contact_mode='both',phone=$2 WHERE id=$1",
          [id, phone],
        );
        assert.deepEqual(
          await db.rows(
            'SELECT phone,slot,verified_at IS NOT NULL AS verified FROM seller_contact_phones WHERE user_id=$1',
            [id],
          ),
          [{ phone, slot: 0, verified: true }],
        );
      }
      return {
        id,
        role,
        session_id: session,
        registration_approval_state: 'approved',
        email_verified_at: new Date().toISOString(),
        phone_verified_at: new Date().toISOString(),
      };
    }
    async function verifySmallMedia(id: string, kind: string) {
      const [stored] = await db.rows<{
        original_key: string;
        content_sha256: string;
        variants: Record<string, unknown>;
      }>(
        "SELECT original_key,content_sha256,variants FROM media WHERE id=$1 AND kind=$2 AND state='ready'",
        [id, kind],
      );
      assert.ok(stored);
      assert.equal(stored.original_key, `originals/${id}.png`);
      assert.equal(
        hash(await storage.get(stored.original_key)),
        stored.content_sha256,
      );
      const key = `processed/${id}/${kind === 'photo' ? watermarkDirectory + '/' : ''}small.webp`;
      const webp = { key, width: 64, height: 48, mime: 'image/webp' };
      assert.deepEqual(stored.variants, {
        thumb: webp,
        small: webp,
        large: webp,
      });
      const metadata = await sharp(await storage.get(key)).metadata();
      assert.deepEqual(
        [metadata.format, metadata.width, metadata.height],
        ['webp', 64, 48],
      );
    }
    async function storedKeys() {
      const root = resolve(process.env.LOCAL_PRIVATE_DIR!, 'objects');
      const entries = await readdir(root, {
        recursive: true,
        withFileTypes: true,
      });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => resolve(entry.parentPath, entry.name))
        .sort();
    }
    try {
      const migrationPool = new Pool({
        connectionString: process.env.TEST_DATABASE_URL,
      });
      try {
        await migrate(migrationPool);
      } finally {
        await migrationPool.end();
      }
      const verifiedPhone = '+79000000011';
      const agent = await account('agent', verifiedPhone),
        admin = await account('admin');
      const { feed, preview } = await feeds.createFromLink(
        agent,
        null,
        { provider: 'cian', url: feedUrl },
        randomUUID(),
      );
      const state = async (id = feed.id) =>
        (
          await db.rows<{ version: number; last_apply_run_id: string }>(
            'SELECT version,last_apply_run_id FROM professional_feed_definitions WHERE id=$1',
            [id],
          )
        )[0]!;
      const latest = async () =>
        imports.report(agent, null, feed.id, (await state()).last_apply_run_id);
      async function scheduleNow(id: string) {
        await db.pool.query(
          "UPDATE professional_feed_definitions SET next_run_at=now()-interval '1 second' WHERE id=$1",
          [id],
        );
      }
      async function apply() {
        await scheduleNow(feed.id);
        assert.equal(await imports.once(), true);
        return latest();
      }
      await assert.rejects(
        trusted.set(admin, feed.id, {
          trusted: true,
          version: (await state()).version,
        }),
        /preview/i,
      );
      assert.equal(await imports.once(), true);
      assert.equal(
        (await imports.report(agent, null, feed.id, preview.runId)).status,
        'succeeded',
      );
      assert.equal((await db.rows('SELECT id FROM listings')).length, 0);
      await trusted.set(admin, feed.id, {
        trusted: true,
        version: (await state()).version,
      });
      assert.equal(await imports.once(), true);
      const stats = (created: number, updated: number, unchanged: number) => ({
        total: 1,
        valid: 1,
        quarantined: 0,
        created,
        updated,
        unchanged,
      });
      assert.deepEqual((await latest()).stats, stats(1, 0, 0));
      const [record] = await db.rows<{ listing_id: string }>(
        'SELECT listing_id FROM professional_feed_records WHERE feed_id=$1',
        [feed.id],
      );
      assert.ok(record);
      const id = record.listing_id;
      async function current() {
        const [row] = await db.rows<{
          price: string;
          version: number;
          published_at: Date;
        }>('SELECT price,version,published_at FROM listings WHERE id=$1', [id]);
        const [photo] = await db.rows<{
          id: string;
          original_key: string;
          content_sha256: string;
          thumbnail: string;
        }>(
          "SELECT id,original_key,content_sha256,variants->'thumb'->>'key' AS thumbnail FROM media WHERE listing_id=$1 AND kind='photo' AND state='ready'",
          [id],
        );
        assert.ok(row && photo);
        await verifySmallMedia(photo.id, 'photo');
        const card = await listings.published(id);
        assert.equal(card.sellerType, 'agent');
        assert.deepEqual(card.contact, {
          messagesAllowed: true,
          phones: [verifiedPhone],
        });
        assert.deepEqual(card.professionals, []);
        assert.equal(card.media.length, 1);
        assert.equal(card.media[0]!.id, photo.id);
        assert.equal(card.price, row.price);
        const { format } = await sharp(
          await storage.get(photo.thumbnail),
        ).metadata();
        assert.equal(format, 'webp');
        const [projection] = await db.rows<{ price: number }>(
          'SELECT price FROM public_search_listings WHERE id=$1',
          [id],
        );
        assert.equal(projection!.price, Number(row.price));
        return { ...row, ...photo };
      }
      const initial = await current();
      const puts = t.mock.method(storage, 'put');
      const reused = await module
        .get(FeedPhotos)
        .prepare([{ url: photoUrl, kind: 'photo' }], undefined, {
          feedId: feed.id,
          externalReference: 'FLAT-42',
          foldReference: true,
        });
      assert.equal(reused[0]?.id, initial.id);
      assert.equal(puts.mock.callCount(), 0);
      // If the snapshot no longer matches under the listing lock, the retry must read it again.
      await assert.rejects(
        db.transaction(async (sql) => {
          await sql.query("UPDATE media SET state='queued' WHERE id=$1", [
            initial.id,
          ]);
          await module.get(FeedPhotos).replace(sql, id, reused);
        }),
        /changed during preparation/,
      );
      await module.get(FeedPhotos).release(reused);
      assert.deepEqual(await current(), initial);
      assert.equal(initial.content_sha256, hash(bytes));
      assert.deepEqual((await apply()).stats, stats(0, 0, 1));
      assert.deepEqual(await current(), initial);
      assert.equal(puts.mock.callCount(), 0);
      xml = cian(9_100_000);
      assert.deepEqual((await apply()).stats, stats(0, 1, 0));
      assert.equal(puts.mock.callCount(), 0);
      const repriced = await current();
      assert.equal(repriced.id, initial.id);
      assert.equal(repriced.version, initial.version + 1);
      assert.equal(repriced.price, '9100000.00');
      assert.deepEqual(repriced.published_at, initial.published_at);
      assert.equal(
        (await readLastPublicPriceSnapshot(db.pool, id))?.price,
        '9100000.00',
      );
      // Content can change while the supplier keeps its URL and all XML fields unchanged.
      bytes = await image('#116655');
      assert.deepEqual((await apply()).stats, stats(0, 1, 0));
      assert.equal(puts.mock.callCount(), photoObjectCount);
      const changed = await current();
      assert.notEqual(changed.id, initial.id);
      assert.equal(changed.content_sha256, hash(bytes));
      assert.equal(changed.version, repriced.version + 1);
      assert.deepEqual(changed.published_at, initial.published_at);
      assert.deepEqual((await apply()).stats, stats(0, 0, 1));
      assert.deepEqual(await current(), changed);
      const files = await storedKeys();
      assert.equal(files.length, photoObjectCount);
      // A trust failure is raised after the replacement real image variants have been written to storage.
      xml = cian(7_000_000, 'Переведите деньги до просмотра квартиры.');
      bytes = await image('#992211');
      const denied = await apply();
      assert.equal(denied.status, 'quarantined');
      assert.equal(denied.stats.quarantined, 1);
      assert.deepEqual(await current(), changed);
      assert.deepEqual(await storedKeys(), files);
      xml = cian(7_000_000);
      bytes = Buffer.from('invalid image');
      assert.equal((await apply()).status, 'quarantined');
      assert.deepEqual(await current(), changed);
      assert.deepEqual(await storedKeys(), files);
      bytes = await image('#bb5522');
      let started!: () => void;
      let resume!: () => void;
      const fetchingPhoto = new Promise<void>((resolve) => {
        started = resolve;
      });
      const resumed = new Promise<void>((resolve) => {
        resume = resolve;
      });
      pausePhoto = () => {
        started();
        return resumed;
      };
      const fetching = apply();
      try {
        await Promise.race([
          fetchingPhoto,
          fetching.then(() => {
            throw Error('worker finished before photo fetch');
          }),
        ]);
        await trusted.set(admin, feed.id, {
          trusted: false,
          version: (await state()).version,
        });
      } finally {
        resume();
      }
      const revoked = await fetching;
      assert.equal(revoked.status, 'failed');
      assert.equal(revoked.error, 'access_revoked');
      await assert.rejects(
        imports.retry(agent, null, feed.id, revoked.id),
        ConflictException,
      );
      assert.deepEqual(await current(), changed);
      assert.deepEqual(await storedKeys(), files);
      assert.equal(
        (await db.rows('SELECT media_id FROM professional_photo_cleanup'))
          .length,
        0,
      );
      const [historical] = await db.rows<{ count: number }>(
        "SELECT count(*)::int AS count FROM listing_history WHERE listing_id=$1 AND event LIKE 'professional.feed.publication%'",
        [id],
      );
      assert.equal(historical?.count, 2);
      pausePhoto = undefined;
      const fresh = await feeds.createFromLink(
        agent,
        null,
        { provider: 'cian' },
        randomUUID(),
      );
      assert.equal(await imports.once(), true);
      assert.equal(
        (await imports.report(agent, null, feed.id, fresh.preview.runId))
          .status,
        'succeeded',
      );
      await trusted.set(admin, feed.id, {
        trusted: true,
        version: (await state()).version,
      });
      const queued = (await state()).last_apply_run_id;
      const replaced = await feeds.createFromLink(
        agent,
        null,
        { provider: 'cian', url: replacementUrl },
        randomUUID(),
      );
      assert.equal(replaced.feed.id, feed.id);
      assert.equal(replaced.feed.trusted, false);
      assert.equal(await imports.once(), true);
      assert.equal(
        (await imports.report(agent, null, feed.id, queued)).status,
        'failed',
      );
      await assert.rejects(
        imports.retry(agent, null, feed.id, queued),
        ConflictException,
      );
      assert.equal(await imports.once(), true);
      assert.equal(
        (await imports.report(agent, null, feed.id, replaced.preview.runId))
          .status,
        'succeeded',
      );
      assert.deepEqual(await current(), changed);
      assert.deepEqual(await storedKeys(), files);
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      const organizations = module.get(Organizations);
      for (const [provider, role] of [
        ['yandex', 'agency'],
        ['avito', 'developer'],
        ['domclick', 'developer'],
      ] as const) {
        await t.test(
          `${role} publishes ${provider} gallery and repeat keeps its public listing and media IDs`,
          async () => {
            const owner = await account(role);
            const org = await organizations.create(
              owner,
              { kind: role, name: `XML ${provider}` },
              randomUUID(),
            );
            const initialManager =
              provider === 'yandex' ? await account('agent') : owner;
            if (initialManager !== owner) {
              const invite = await organizations.invite(owner, org.id, {
                userId: initialManager.id,
                role: 'admin',
              });
              await organizations.decideInvitation(
                initialManager,
                invite.id,
                'accepted',
              );
            }
            const url = `https://delivery.example.test/${provider}.xml`;
            const connected = await feeds.createFromLink(
              initialManager,
              org.id,
              { provider, url },
              randomUUID(),
            );
            const feedId = connected.feed.id;
            assert.equal(await imports.once(), true);
            const check = await imports.report(
              owner,
              org.id,
              feedId,
              connected.preview.runId,
            );
            assert.equal(check.stats.valid, 1);
            await trusted.set(admin, feedId, {
              trusted: true,
              version: (await state(feedId)).version,
            });
            async function run() {
              assert.equal(await imports.once(), true);
              return imports.report(
                owner,
                org.id,
                feedId,
                (await state(feedId)).last_apply_run_id,
              );
            }
            async function delivery(
              outcome: 'created' | 'updated' | 'unchanged',
            ) {
              if (outcome !== 'created') await scheduleNow(feedId);
              const result = await run();
              assert.equal(result.status, 'succeeded');
              const summary = (await feeds.links(owner, org.id)).find(
                (link) => link.id === feedId,
              );
              assert.ok(summary?.lastSuccessAt);
              assert.ok(summary.nextRunAt);
              assert.deepEqual(result.stats, {
                ...stats(0, 0, 0),
                [outcome]: 1,
              });
              const records = await db.rows<{ listing_id: string }>(
                'SELECT listing_id FROM professional_feed_records WHERE feed_id=$1',
                [feedId],
              );
              assert.equal(records.length, 1);
              const id = records[0]!.listing_id;
              const response = await fetch(`${base}/v1/listings/${id}/public`);
              assert.equal(response.status, 200);
              const card = (await response.json()) as {
                id: string;
                sellerType: string;
                media: {
                  id: string;
                  kind: string;
                  variants: { thumb: { url: string } };
                }[];
              };
              assert.equal(card.id, id);
              assert.equal(card.sellerType, role);
              const kinds = {
                domclick: ['photo', 'floor_plan'],
                yandex: ['photo', 'photo'],
                avito: ['photo'],
              };
              assert.deepEqual(
                card.media.map((x) => x.kind),
                kinds[provider],
              );
              for (const asset of card.media) {
                await verifySmallMedia(asset.id, asset.kind);
                const thumbnail = await fetch(
                  new URL(asset.variants.thumb.url, base),
                );
                assert.equal(thumbnail.status, 200);
                assert.equal(
                  (
                    await sharp(
                      Buffer.from(await thumbnail.arrayBuffer()),
                    ).metadata()
                  ).format,
                  'webp',
                );
              }
              // The home-page recent list excludes XML. The public catalogue
              // still has to preserve the cover and order, excluding plans.
              const recent = await fetch(`${base}/v1/search/recent`);
              assert.equal(recent.status, 200);
              const { items } = (await recent.json()) as {
                items: { id: string }[];
              };
              assert.equal(
                items.some((item) => item.id === id),
                false,
              );
              const search = module.get(Search);
              const cards = await search.cards(await search.publicRows([id]));
              assert.equal(cards.length, 1);
              assert.equal(cards[0]!.id, id);
              assert.deepEqual(
                cards[0]!.media.map((item) => item.id),
                card.media
                  .filter((item) => item.kind === 'photo')
                  .map((item) => item.id),
              );
              return { id, media: card.media.map((x) => x.id) };
            }
            const writesBeforeCreate = puts.mock.callCount();
            const first = await delivery('created');
            assert.equal(
              puts.mock.callCount() - writesBeforeCreate,
              {
                avito: photoObjectCount,
                domclick: photoObjectCount + planObjectCount,
                yandex: 2 * photoObjectCount,
              }[provider],
            );
            const writesAfterCreate = puts.mock.callCount();
            assert.deepEqual(await delivery('unchanged'), first);
            assert.equal(puts.mock.callCount(), writesAfterCreate);
            if (provider === 'avito') {
              const originalExists = storage.exists.bind(storage);
              const boundary = t.mock.method(
                storage,
                'exists',
                async (key: string) => {
                  const available = await originalExists(key);
                  if (key.startsWith('originals/')) {
                    await db.pool.query(
                      "UPDATE media SET state='queued' WHERE id=$1",
                      [first.media[0]],
                    );
                  }
                  return available;
                },
              );
              await scheduleNow(feedId);
              const interrupted = await run();
              boundary.mock.restore();
              assert.equal(interrupted.status, 'running');
              assert.equal(puts.mock.callCount(), writesAfterCreate);
              await db.pool.query(
                "UPDATE media SET state='ready' WHERE id=$1",
                [first.media[0]],
              );
              const resumed = await db.pool.query(
                "UPDATE professional_import_jobs SET available_at=now() WHERE run_id=$1 AND state='pending'",
                [interrupted.id],
              );
              assert.equal(resumed.rowCount, 1);
              assert.deepEqual((await run()).stats, stats(0, 0, 1));
              assert.equal(puts.mock.callCount(), writesAfterCreate);
              // A lost rendition must be restored even if the supplier keeps the same bytes.
              const [thumbnail] = await db.rows<{ key: string }>(
                "SELECT variants->'thumb'->>'key' AS key FROM media WHERE id=$1",
                [first.media[0]],
              );
              await storage.delete(thumbnail!.key);
              const repaired = await delivery('updated');
              assert.notEqual(repaired.media[0], first.media[0]);
              assert.equal(
                puts.mock.callCount() - writesAfterCreate,
                photoObjectCount,
              );
              assert.deepEqual(await delivery('unchanged'), repaired);
              assert.equal(
                puts.mock.callCount() - writesAfterCreate,
                photoObjectCount,
              );
            }
            if (provider === 'yandex') {
              const original = yandexOffer(
                'Y42',
                'Омск, Московская, 2',
                `<image>${secondPhotoUrl}</image><image>${photoUrl}</image>`,
              );
              partnerLinks.set(url, yandexFeed(original));
              assert.deepEqual(await delivery('updated'), {
                id: first.id,
                media: [...first.media].reverse(),
              });
              assert.equal(puts.mock.callCount(), writesAfterCreate);
              await organizations.setMember(owner, org.id, {
                userId: initialManager.id,
                role: 'member',
                active: true,
              });
              partnerLinks.set(
                url,
                yandexFeed(
                  original,
                  yandexOffer(
                    'Y43',
                    'Омск, Московская, 5',
                    `<image>${photoUrl}</image>`,
                  ),
                ),
              );
              const checked = await feeds.createFromLink(
                owner,
                org.id,
                { provider },
                randomUUID(),
              );
              assert.equal(checked.feed.id, feedId);
              assert.equal(checked.feed.trusted, true);
              assert.equal(await imports.once(), true);
              const preview = await imports.report(
                owner,
                org.id,
                feedId,
                checked.preview.runId,
              );
              assert.equal(preview.stats.valid, 2);
              await scheduleNow(feedId);
              const next = await run();
              assert.equal(next.status, 'succeeded');
              assert.equal(next.stats.created, 1);
              assert.equal(next.stats.unchanged, 1);
              const [job] = await db.rows<{ requested_by: string }>(
                'SELECT requested_by FROM professional_import_runs WHERE id=$1',
                [next.id],
              );
              assert.equal(job?.requested_by, owner.id);
              const published = await db.rows<{
                id: string;
                seller_id: string;
                external_reference: string;
              }>(
                'SELECT l.id,l.seller_id,r.external_reference FROM professional_feed_records r JOIN listings l ON l.id=r.listing_id WHERE r.feed_id=$1 ORDER BY r.external_reference',
                [feedId],
              );
              assert.equal(published.length, 2);
              assert.deepEqual(published[0], {
                id: first.id,
                seller_id: initialManager.id,
                external_reference: 'Y42',
              });
              assert.equal(published[1]!.external_reference, 'Y43');
              assert.equal(published[1]!.seller_id, owner.id);
              assert.equal(
                puts.mock.callCount() - writesAfterCreate,
                photoObjectCount,
              );
              const [secondAsset] = await db.rows<{ id: string }>(
                'SELECT id FROM media WHERE listing_id=$1',
                [published[1]!.id],
              );
              assert.ok(secondAsset && !first.media.includes(secondAsset.id));
              const newCard = await fetch(
                `${base}/v1/listings/${published[1]!.id}/public`,
              );
              assert.equal(newCard.status, 200);
              assert.equal(
                ((await newCard.json()) as { id: string }).id,
                published[1]!.id,
              );
            }
            if (provider === 'domclick') {
              // Moving the same bytes from plan to photo (and back) must update the published kinds.
              partnerLinks.set(
                url,
                partnerFeeds.domclick
                  .replace(
                    `<image>${photoUrl}</image>`,
                    `<image>${planUrl}</image>`,
                  )
                  .replace(
                    `<plan>${planUrl}</plan>`,
                    `<plan>${photoUrl}</plan>`,
                  ),
              );
              const swapped = await delivery('updated');
              assert.ok(swapped.media.every((id) => !first.media.includes(id)));
              assert.equal(
                puts.mock.callCount() - writesAfterCreate,
                photoObjectCount + planObjectCount,
              );
              const swappedRows = await db.rows<{
                kind: string;
                content_sha256: string;
              }>(
                'SELECT kind,content_sha256 FROM media WHERE listing_id=$1 ORDER BY feed_photo_position',
                [first.id],
              );
              assert.deepEqual(swappedRows, [
                { kind: 'photo', content_sha256: hash(planBytes) },
                { kind: 'floor_plan', content_sha256: hash(bytes) },
              ]);
              assert.deepEqual(await delivery('unchanged'), swapped);
              // Domclick's supported flat-level plan does not satisfy the photo requirement on its own.
              partnerLinks.set(
                url,
                partnerFeeds.domclick.replace(
                  `<images><image>${photoUrl}</image></images>`,
                  '',
                ),
              );
              await scheduleNow(feedId);
              const rejected = await run();
              assert.equal(rejected.stats.quarantined, 1);
              assert.deepEqual(
                (await listings.published(first.id)).media.map((x) => x.id),
                swapped.media,
              );
            }
          },
        );
      }
      await t.test(
        'successful source reports compare immutable XML snapshots',
        async () => {
          const reviewer = await account('agent');
          const offer = (ref: string, price: number) =>
            cian(price)
              .replace('flat-42', ref)
              .match(/<Object>[\s\S]*?<\/Object>/)![0];
          function sendFile(...offers: string[]) {
            xml =
              '<Feed><Feed_Version>2</Feed_Version>' +
              offers.join('') +
              '</Feed>';
          }
          sendFile(offer('flat-a', 2_000_000), offer('flat-b', 3_000_000));
          const link = await feeds.createFromLink(
            reviewer,
            null,
            { provider: 'cian', url: feedUrl },
            randomUUID(),
          );
          const source = link.feed.id;
          const compare = (run: string, query: Record<string, unknown> = {}) =>
            imports.comparison(reviewer, null, source, run, query);
          async function finish() {
            assert.equal(await imports.once(), true);
            return (await state(source)).last_apply_run_id;
          }
          await imports.once();
          assert.equal(
            (await compare(link.preview.runId)).reason,
            'run_not_eligible',
          );
          await trusted.set(admin, source, {
            trusted: true,
            version: (await state(source)).version,
          });
          const first = await finish();
          assert.equal((await compare(first)).reason, 'no_previous_run');

          sendFile(offer('FLAT-A', 2_100_000), offer('flat-c', 4_000_000));
          await scheduleNow(source);
          const second = await finish();
          const p1 = await compare(second, { limit: 1 });
          assert.equal(p1.status, 'available');
          assert.deepEqual(p1.counts, {
            added: 1,
            missing: 1,
            returned: 0,
            price_changed: 1,
          });
          assert.ok(p1.nextCursor);
          const p2 = await compare(second, { limit: 1, after: p1.nextCursor });
          assert.ok(p2.nextCursor);
          const p3 = await compare(second, { limit: 1, after: p2.nextCursor });
          assert.equal(p3.nextCursor, null);
          const changes = [...p1.items, ...p2.items, ...p3.items];
          assert.equal(
            new Set(changes.map((row) => row.externalReference.toLowerCase()))
              .size,
            3,
          );
          const price = changes.find((row) => row.kind === 'price_changed')!;
          assert.deepEqual(
            [price.previousPrice, price.currentPrice],
            [2_000_000, 2_100_000],
          );
          const missing = changes.find((row) => row.kind === 'missing')!;
          assert.deepEqual(
            [missing.previousPrice, missing.currentPrice],
            [3_000_000, null],
          );
          assert.ok(missing.title);
          assert.ok(missing.listingId);
          assert.equal(
            (await listings.published(missing.listingId)).id,
            missing.listingId,
          );

          sendFile(offer('flat-a', 2_100_000), offer('FLAT-B', 3_100_000));
          await scheduleNow(source);
          const third = await finish();
          const returning = await compare(third, { kind: 'returned' });
          assert.equal(returning.previousRunId, second);
          assert.deepEqual(returning.counts, {
            added: 0,
            missing: 1,
            returned: 1,
            price_changed: 0,
          });
          assert.equal(returning.items.length, 1);
          const row = returning.items[0]!;
          assert.deepEqual(
            [row.listingId, row.previousPrice, row.currentPrice],
            [missing.listingId, 3_000_000, 3_100_000],
          );
          assert.deepEqual((await compare(second, { kind: 'missing' })).items, [
            missing,
          ]);
          await assert.rejects(compare(third, { after: 'invalid!' }));
          await assert.rejects(
            imports.comparison(agent, null, source, third, {}),
          );
          await assert.rejects(
            imports.comparison(reviewer, null, source, preview.runId, {}),
          );
        },
      );
    } finally {
      await app.close();
      if (previousHosts === undefined) delete process.env.FEED_ALLOWED_HOSTS;
      else process.env.FEED_ALLOWED_HOSTS = previousHosts;
    }
  },
);
