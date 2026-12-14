import { headers } from 'next/headers';
import '../../../components/admin-demo/admin.css';
import '../../../components/admin-demo/screens.css';
import '../../../components/admin-demo/chat.css';
import '../../../components/admin-demo/reports.css';
import '../../../components/admin-demo/accounts.css';
import { notFound } from 'next/navigation';
import { previewOrigin } from '../../../components/admin-demo/local';
import AdminDemo from '../../../components/admin-demo/app';
export const metadata = {
  title: 'Кабинет сотрудника · РАУИ',
  robots: { index: false, follow: false },
};
export default async function Page() {
  if (!previewOrigin((await headers()).get('host'))) notFound();
  return <AdminDemo />;
}
