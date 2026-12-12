import type { SearchDefinition } from '@raui/types/product';
import { encodeSearchDefinition } from './search-url-definition';

export function catalogHref(definition: SearchDefinition) {
  return (
    '/search?' +
    new URLSearchParams({ definition: encodeSearchDefinition(definition) })
  );
}

export const catalogNavigation = [
  { label: 'Аренда', href: '/snyat' },
  { label: 'Посуточно', href: catalogHref({ dealType: 'short_rent' }) },
  { label: 'Продажа', href: '/kupit' },
  { label: 'Новостройки', href: catalogHref({ category: 'new_build' }) },
  { label: 'Дома', href: catalogHref({ category: 'house' }) },
  { label: 'Участки', href: catalogHref({ category: 'land' }) },
  { label: 'Коммерческая', href: catalogHref({ category: 'commercial' }) },
  { label: 'Новости', href: '/news' },
  { label: 'Полезное', href: '/articles' },
  { label: 'Сервисы', href: '/services' },
  { label: 'Мобильная версия', href: '/services#mobile', compactOnly: true },
];
