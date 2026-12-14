import Link from 'next/link';
import DeskHelp from './desk-help';
import styles from './staff-overview.module.css';

const sections = [
  {
    href: '/admin/moderation',
    label: 'Проверка объявлений',
    hint: 'Откройте материалы объекта или отзыв о специалисте и примите решение.',
    permission: 'moderation.read',
    queue: true,
  },
  {
    href: '/admin/registration-approvals',
    label: 'Проверка регистраций',
    hint: 'Проверьте заявки новых пользователей и укажите причину решения.',
    permission: 'registration.read',
    queue: true,
  },
  {
    href: '/admin/search',
    label: 'Поиск пользователей и объявлений',
    hint: 'Найдите пользователя, организацию или объект по данным из обращения.',
    queue: false,
  },
  {
    href: '/admin/staff',
    label: 'Права сотрудников',
    hint: 'Выдайте или отзовите права сотрудника на просмотр и принятие решений.',
    queue: false,
  },
  {
    href: '/admin/feeds',
    label: 'Автопубликация из XML',
    hint: 'Проверьте разрешённые источники импорта объявлений.',
    queue: false,
  },
  {
    href: '/admin/reports',
    label: 'Жалобы',
    hint: 'Откройте жалобы на объявления.',
    permission: 'support.complaints',
    queue: true,
  },
  {
    href: '/admin/support',
    label: 'Обращения в поддержку',
    permission: 'support.chat',
    hint: 'Прочитайте вопрос и ответьте пользователю в карточке обращения.',
    queue: true,
  },
  {
    href: '/admin/feedback',
    label: 'Предложения о портале',
    hint: 'Рассмотрите отзывы о работе сайта и предложения пользователей.',
    queue: true,
  },
  {
    href: '/admin/audit',
    label: 'Журнал действий',
    hint: 'Посмотрите, кто и когда изменил данные или принял решение.',
    queue: false,
  },
  {
    href: '/admin/operations',
    label: 'Состояние сайта',
    hint: 'Проверьте доступность поиска, базы данных и обработку фоновых задач.',
    queue: false,
  },
];

export default function StaffNavigation({
  role,
  staffReadPermissions = [],
  grouped = false,
}: {
  role: string;
  staffReadPermissions?: readonly string[] | undefined;
  grouped?: boolean;
}) {
  const admin = role === 'admin';
  const allowed = sections.filter(
    (section) =>
      admin ||
      (section.permission === 'moderation.read' &&
        staffReadPermissions.some(
          (p) => p === 'moderation.photo' || p === 'moderation.text',
        )) ||
      (section.permission && staffReadPermissions.includes(section.permission)),
  );
  if (!allowed.length) return null;
  if (!grouped)
    return (
      <nav
        className="actions"
        aria-label={admin ? 'Разделы администратора' : 'Разделы сотрудника'}
      >
        {allowed.map((section) => (
          <Link key={section.href} href={section.href}>
            {section.label}
          </Link>
        ))}
      </nav>
    );
  return (
    <nav aria-label="Рабочие разделы" className={styles.groups}>
      {[true, false].map((queue) => {
        const group = allowed.filter((section) => section.queue === queue);
        if (!group.length) return null;
        return (
          <section key={String(queue)} className={styles.group}>
            <h2>{queue ? 'Требуют внимания' : 'Управление'}</h2>
            <ul className={styles.links}>
              {group.map((section) => (
                <li key={section.href}>
                  <Link href={section.href}>{section.label}</Link>
                  <DeskHelp label={section.label} text={section.hint} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
