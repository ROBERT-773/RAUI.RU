import Link from 'next/link';
import { companyDetailsHref, supportContacts } from '../lib/site-operator';
import styles from './site-footer.module.css';

const groups: ReadonlyArray<{
  title: string;
  homeTitle: string;
  links: readonly (readonly [string, string])[];
}> = [
  {
    title: 'Недвижимость',
    homeTitle: 'Недвижимость',
    links: [
      ['Купить недвижимость', '/kupit'],
      ['Снять жильё', '/snyat'],
      ['Поиск на карте', '/search?mode=map'],
      ['Агенты и агентства', '/professionals'],
    ],
  },
  {
    title: 'Новости и полезное',
    homeTitle: 'Новости и статьи',
    links: [
      ['Новости недвижимости', '/news'],
      ['Статьи о недвижимости', '/articles'],
      ['Документы для сделки', '/articles/sdelka'],
      ['Жильё по регионам', '/articles/regions'],
    ],
  },
  {
    title: 'Помощь и сервисы',
    homeTitle: 'Поддержка и сервисы',
    links: [
      ['Служба поддержки', '/support'],
      ['Сервисы', '/services'],
      ['Мобильная версия сайта', '/services#mobile'],
      ['Карта сайта', '/sitemap'],
      ['Правила размещения', '/support/placement-rules'],
      ['Пользовательское соглашение', '/terms'],
      ['Политика конфиденциальности', '/privacy'],
      ['Статус обращения', '/support/status'],
    ],
  },
];

const homeOmittedLinks = new Set([
  '/search?mode=map',
  '/sitemap',
  '/services#mobile',
]);

function FooterContacts({ className }: { className: string | undefined }) {
  return (
    <address className={className}>
      {supportContacts.map(({ label, href }) => (
        <a key={href} href={href}>
          {label}
        </a>
      ))}
      <Link href={companyDetailsHref}>О компании и реквизиты</Link>
    </address>
  );
}

function HomeFooter() {
  return (
    <footer
      className={styles.home}
      id="raui-footer"
      aria-label="Разделы и контакты РАУИ"
      tabIndex={-1}
    >
      <div className={styles.inner}>
        <div className={styles.top}>
          <div className={styles.actions}>
            <Link
              className={styles.primary}
              href="/account?action=register"
              prefetch={false}
            >
              Присоединиться к РАУИ
            </Link>
            <a href="/?feedback=1#beta-feedback">Оставить отзыв о сайте</a>
          </div>
          <a className={styles.backToTop} href="#page-top">
            Наверх <span aria-hidden="true">↑</span>
          </a>
        </div>
        <nav
          className={styles.utilities}
          aria-label="Карта сайта и мобильная версия"
        >
          <Link href="/sitemap">Карта сайта</Link>
          <Link href="/services#mobile">Мобильная версия сайта</Link>
        </nav>
        <div className={styles.groups}>
          {groups.map(({ homeTitle, links }) => (
            <nav key={homeTitle} aria-label={homeTitle + ' в подвале'}>
              <details name="home-footer-groups">
                <summary>{homeTitle}</summary>
                <ul>
                  {links
                    .filter(([, href]) => !homeOmittedLinks.has(href))
                    .map(([label, href]) => (
                      <li key={href}>
                        <Link href={href}>{label}</Link>
                      </li>
                    ))}
                </ul>
              </details>
            </nav>
          ))}
        </div>
        <FooterContacts className={styles.contacts} />
      </div>
    </footer>
  );
}

export default function SiteFooter({
  variant = 'default',
}: {
  variant?: 'default' | 'home';
}) {
  if (variant === 'home') return <HomeFooter />;

  return (
    <footer className="raui-footer">
      <div className="raui-footer-grid">
        {groups.map(({ title, links }) => (
          <nav key={title} aria-label={title + ' в подвале'}>
            <h2>{title}</h2>
            {links.map(([label, href]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
          </nav>
        ))}
      </div>
      <div className="raui-footer-base">
        <FooterContacts className="raui-footer-contacts" />
        <a href="#page-top">
          Наверх <span aria-hidden="true">↑</span>
        </a>
      </div>
    </footer>
  );
}
