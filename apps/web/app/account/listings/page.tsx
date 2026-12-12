import type { Metadata } from 'next';
import OwnerListings from '../../../components/owner-listings';
import { publicRegions } from '../../../lib/server';
export const metadata: Metadata = {
  title: 'Мои объявления — RAUI.RU',
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    agency?: string | string[];
    status?: string | string[];
    tab?: string | string[];
  }>;
}) {
  const [regions, { agency, status, tab }] = await Promise.all([
    publicRegions(),
    searchParams,
  ]);
  return (
    <main id="content">
      <OwnerListings
        key={JSON.stringify([agency, status, tab])}
        initialFeedTab={tab === 'feed'}
        initialQualityTab={tab === 'quality'}
        initialStatus={typeof status === 'string' ? status : ''}
        regions={regions}
        initialAgencyId={typeof agency === 'string' ? agency : ''}
      />
    </main>
  );
}
