import type { Metadata } from 'next';
import OwnerListings from '../../../../components/owner-listings';
import { publicRegions } from '../../../../lib/server';

export const metadata: Metadata = {
  title: 'Новое объявление — RAUI.RU',
  robots: { index: false, follow: false },
};

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    agency?: string | string[];
    draft?: string | string[];
    listing?: string | string[];
  }>;
}) {
  const [regions, { agency, draft, listing }] = await Promise.all([
    publicRegions(),
    searchParams,
  ]);
  return (
    <main id="content">
      <OwnerListings
        key={JSON.stringify([agency, draft, listing])}
        creationOnly
        regions={regions}
        initialAgencyId={typeof agency === 'string' ? agency : ''}
        initialDraftId={
          typeof draft === 'string' &&
          idPattern.test(draft.replace(/^browser-/, ''))
            ? draft
            : ''
        }
        initialListingId={
          typeof listing === 'string' && idPattern.test(listing) ? listing : ''
        }
      />
    </main>
  );
}
