import RegionalCatalogPage, {
  catalogMetadata,
} from '../../../components/region-catalog-page';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return catalogMetadata(null, 'long_rent');
}
export default function Page() {
  return <RegionalCatalogPage slug={null} intent="long_rent" />;
}
