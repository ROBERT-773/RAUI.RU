import { createElement as h } from 'react';

export default function VisitorStatisticsChoice({
  onChoose,
}: {
  onChoose: (choice: 'yes' | 'no') => void;
}) {
  return h(
    'section',
    {
      className: 'visitor-statistics-choice',
      'aria-label': 'Статистика посещений',
    },
    h(
      'p',
      null,
      'Разрешить ',
      h('span', { className: 'statistics-purpose' }, 'сбор статистики через '),
      'Яндекс Метрику? ',
      h('a', { href: '/privacy#statistics' }, 'Подробнее'),
    ),
    h(
      'div',
      null,
      h(
        'button',
        { type: 'button', onClick: () => onChoose('yes') },
        'Разрешить',
      ),
      h(
        'button',
        { type: 'button', onClick: () => onChoose('no') },
        'Отказаться',
      ),
    ),
  );
}
