import Link from 'next/link';
import Breadcrumbs from '../../../components/breadcrumbs';

export default function NotFound() {
  return (
    <main id="content">
      <Breadcrumbs
        items={[
          { label: 'Главная', href: '/' },
          { label: 'Поиск недвижимости', href: '/search' },
          { label: 'Объявление недоступно', href: '#content' },
        ]}
      />
      <h1>Объявление недоступно</h1>
      <p>Оно снято с публикации или не существует.</p>
      <Link href="/search">Вернуться к поиску</Link>
    </main>
  );
}
