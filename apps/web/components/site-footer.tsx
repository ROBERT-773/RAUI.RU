import Link from 'next/link';
import { companyDetailsHref, supportContacts } from '../lib/site-operator';

const groups = [
  {
    title: 'Недвижимость',
    links: [
      ['Купить недвижимость', '/kupit'],
      ['Снять жильё', '/snyat'],
      ['Поиск на карте', '/search?mode=map'],
      ['Агенты и агентства', '/professionals'],
    ],
  },
  {
    title: 'Новости и полезное',
    links: [
      ['Новости недвижимости', '/news'],
      ['Статьи о недвижимости', '/articles'],
      ['Документы для сделки', '/articles/sdelka'],
      ['Жильё по регионам', '/articles/regions'],
    ],
  },
  {
    title: 'Помощь и сервисы',
    links: [
      ['Служба поддержки', '/support'],
      ['Правила размещения', '/support/placement-rules'],
      ['Пользовательское соглашение', '/terms'],
      ['Политика конфиденциальности', '/privacy'],
      ['Статус обращения', '/support/status'],
      ['Отели России', '/hotels'],
    ],
  },
] as const;

export default function SiteFooter() {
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
        <nav className="raui-footer-contacts" aria-label="Контакты портала">
          {supportContacts.map(({ label, href }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
          <Link href={companyDetailsHref}>О компании и реквизиты</Link>
        </nav>
        <a href="#page-top">
          Наверх <span aria-hidden="true">↑</span>
        </a>
      </div>
    </footer>
  );
}
