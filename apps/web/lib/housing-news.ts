import 'server-only';
import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import sources from '../content/news-sources.json';

export const newsSources = sources;
type Headline = {
  source: string;
  title: string;
  url: string;
  published: string;
};
type Feed = { items: Headline[]; checked: Record<string, string> };
const maxAge = 90 * 24 * 60 * 60 * 1000;
const publishers = new Map(
  sources.map((s) => [
    s.id,
    { origin: new URL(s.href).origin, pattern: new RegExp(s.articlePattern) },
  ]),
);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function timestamp(value: unknown, now: number) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
  )
    return NaN;
  const time = Date.parse(value);
  return time <= now &&
    new Date(time).toISOString().replace('.000Z', 'Z') === value
    ? time
    : NaN;
}

export function parseHousingNews(value: unknown, now = new Date()): Feed {
  const feed: Feed = { items: [], checked: {} };
  if (
    !record(value) ||
    value.format !== 1 ||
    !Array.isArray(value.items) ||
    !record(value.checked)
  )
    return feed;
  const current = now.getTime();
  for (const { id } of sources) {
    const stamp = value.checked[id];
    if (typeof stamp === 'string' && Number.isFinite(timestamp(stamp, current)))
      feed.checked[id] = stamp;
  }
  const seen = new Set<string>();
  for (const item of value.items.slice(0, 256)) {
    if (!record(item)) continue;
    const { source, title, url, published } = item;
    if (
      typeof source !== 'string' ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 350 ||
      typeof url !== 'string' ||
      typeof published !== 'string' ||
      seen.has(url) ||
      !(timestamp(published, current) >= current - maxAge)
    )
      continue;
    const publisher = publishers.get(source);
    const link = URL.canParse(url) ? new URL(url) : null;
    if (
      !publisher ||
      !link ||
      link.origin !== publisher.origin ||
      link.username ||
      link.password ||
      link.hash ||
      !publisher.pattern.test(link.pathname + link.search) ||
      link.href !== url
    )
      continue;
    seen.add(url);
    feed.items.push({ source, title, url, published });
  }
  feed.items.sort(
    (a, b) =>
      b.published.localeCompare(a.published) || a.url.localeCompare(b.url),
  );
  return feed;
}

export async function readHousingNews(): Promise<Feed> {
  const location =
    process.env.RAUI_HOUSING_NEWS_FILE ||
    (process.env.DEPLOYMENT_ENV === 'production' ||
    process.env.DEPLOYMENT_ENV === 'staging'
      ? '/runtime-private/editorial-news/headlines.json'
      : resolve('.cache/editorial-news/headlines.json'));
  try {
    const file = await open(location, 'r');
    try {
      const stats = await file.stat();
      if (stats.isFile() && stats.size <= 256 * 1024)
        return parseHousingNews(JSON.parse(await file.readFile('utf8')));
    } finally {
      await file.close();
    }
  } catch {
    // The source links remain available before the first successful refresh.
  }
  return { items: [], checked: {} };
}
