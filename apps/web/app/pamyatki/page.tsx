import { headers } from 'next/headers';
import Link from 'next/link';
import guides from '../../content/regional-guides.json';
import { PageBreadcrumbs } from '../../components/breadcrumbs';
import { Questions } from '../../components/regional-notes';
import GuideCalculator from '../../components/guide-calculator';
import { publicPageMeta } from '../../components/public-page-meta';
import { site } from '../../lib/server';
import styles from '../../components/regional-notes.module.css';
const title = 'Осмотр и расчёт расходов';
export const metadata = {
  ...publicPageMeta({
    title,
    description:
      'Памятки для покупки квартиры, длительной и посуточной аренды жилья и выбора офиса. Рассчитайте расходы по договору.',
    url: site + '/pamyatki',
  }),
  robots: { index: false, follow: true },
};
export default async function Guides() {
  const nonce = (await headers()).get('x-nonce');
  return (
    <main id="content" className={styles.guide}>
      <PageBreadcrumbs title={title} />
      <h1>{title}</h1>
      <nav className={styles.refs} aria-label="Калькуляторы">
        {guides.map((g) => (
          <a href={'#' + g.kind} key={g.kind}>
            {g.name}
          </a>
        ))}
      </nav>
      {guides.map((g) => (
        <section key={g.kind} id={g.kind}>
          <header>
            <h2>{g.name}</h2>
          </header>
          <div className={styles.columns}>
            <section>
              <h3>{g.title}</h3>
              <ul>
                {g.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              {g.conditions.length > 0 && (
                <>
                  <h3>Доступ и эксплуатация</h3>
                  <ul>
                    {g.conditions.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
            <section>
              <h3>{g.calc}</h3>
              <p>{g.explain}</p>
              <GuideCalculator inputs={g.inputs} kind={g.kind} />
            </section>
          </div>
        </section>
      ))}
      <Questions items={guides.flatMap((g) => g.faq)} nonce={nonce} />
      <Link href="/sitemap#cities">К городам и регионам</Link>
    </main>
  );
}
