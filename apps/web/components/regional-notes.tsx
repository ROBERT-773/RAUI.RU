import Link from 'next/link';
import type { RegionPage } from '../lib/regional-pages';
import { regionalLinks } from '../lib/regional-pages';
import { jsonLd } from '../lib/security';
import styles from './regional-notes.module.css';

export function Questions({
  items,
  nonce,
}: {
  items: { q: string; a: string }[];
  nonce: string | null;
}) {
  if (!items.length) return null;
  return (
    <section>
      <h2>Вопросы и ответы</h2>
      {items.map(({ q, a }) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
      <script
        type="application/ld+json"
        nonce={nonce ?? undefined}
        dangerouslySetInnerHTML={{
          __html: jsonLd({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: items.map(({ q, a }) => ({
              '@type': 'Question',
              name: q,
              acceptedAnswer: { '@type': 'Answer', text: a },
            })),
          }),
        }}
      />
    </section>
  );
}
function First({ page }: { page: RegionPage }) {
  const call: Record<string, string> = {
    index: 'Разместите первый объект',
    office: 'Предложите первый офис в аренду',
    buy: 'Разместите первое объявление о продаже квартиры',
    rent: 'Добавьте первую квартиру для долгой аренды',
    day: 'Предложите первую квартиру на сутки',
  };
  return (
    <aside className={styles.first} aria-label="Первое объявление">
      <h2>
        {call[page.kind]} {page.where}
      </h2>
      <p>
        Здесь пока нет предложений. После модерации ваше объявление появится в
        подборке.
      </p>
      <p>
        Собственнику бесплатно в пределах{' '}
        <Link href="/support/placement-rules">лимита</Link>. Агентам и
        агентствам доступны ручная подача и{' '}
        <Link href="/support/xml">XML-фид</Link>.
      </p>
      <Link
        prefetch={false}
        className={styles.action}
        href="/account?action=publish"
      >
        Разместить объявление
      </Link>
    </aside>
  );
}
export default function RegionalNotes({
  page,
  first,
  nonce,
}: {
  page: RegionPage;
  first: boolean;
  nonce: string | null;
}) {
  const links = regionalLinks(page);
  return (
    <article
      id="region-guide"
      className={styles.guide}
      aria-label={'Справочник · ' + page.location}
    >
      <header>
        <h2>{page.headline}</h2>
        <p>{page.tip}</p>
      </header>
      <div className={styles.columns}>
        <div>
          {page.sections.map((section) => (
            <section id={section.anchor} key={section.anchor}>
              {section.label && <p className={styles.label}>{section.label}</p>}
              <h2>{section.heading}</h2>
              {section.lines.map((s) => (
                <p key={s}>{s}</p>
              ))}
              <div className={styles.refs}>
                {section.sources.map((s) => (
                  <a href={s.url} key={s.url} rel="noreferrer">
                    {s.label}
                  </a>
                ))}
                <small>Сверено 21.12.2026</small>
              </div>
              <h3>
                {section.anchor === 'industrial' ? 'На площадке' : 'На осмотре'}
              </h3>
              <ul>
                {section.checks.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </section>
          ))}
          {page.question && (
            <section>
              <h3>Спросите собственника</h3>
              <p>{page.question}</p>
            </section>
          )}
        </div>
        <section>
          <h2>Цены и ставки</h2>
          {page.tables.map((t) => (
            <table key={t.title}>
              <caption>{t.title}</caption>
              <thead>
                <tr>
                  <th scope="col">Сегмент</th>
                  <th scope="col">{t.value}</th>
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row">
                      {r.label}
                      {r.url && (
                        <small>
                          <a href={r.url} rel="noreferrer">
                            {r.source}
                          </a>
                        </small>
                      )}
                      {r.count && <small>{r.count}</small>}
                    </th>
                    <td>
                      {r.price}
                      {r.note && <small>{r.note}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
          {page.note && <p>{page.note}</p>}
          {page.insight && <p className={styles.insight}>{page.insight}</p>}
        </section>
      </div>
      <Questions items={page.faq} nonce={nonce} />
      <nav className={styles.refs} aria-label="Местные ориентиры">
        {page.kind !== 'index' && (
          <>
            <Link href={'/pamyatki#' + page.kind}>Калькулятор и памятка</Link>
            <Link
              href={
                page.cityPath +
                (page.kind === 'office' ? '#industrial' : '#districts')
              }
            >
              {page.kind === 'office'
                ? 'Площадки и подъезды'
                : 'Районы и транспорт'}
            </Link>
          </>
        )}
        {links.map((l) => (
          <Link prefetch={false} href={l.path} key={l.path}>
            {l.name}
          </Link>
        ))}
        <Link href="/sitemap#cities">Другие города</Link>
      </nav>
      {first && <First page={page} />}
    </article>
  );
}
