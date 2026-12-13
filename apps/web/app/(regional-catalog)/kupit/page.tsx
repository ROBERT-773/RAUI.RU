import RegionalCatalogPage, {
  catalogMetadata,
} from '../../../components/region-catalog-page';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return catalogMetadata(null, 'sale');
}
export default function Page() {
  return <RegionalCatalogPage slug={null} intent="sale" />;
}
