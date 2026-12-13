import RegionalCatalogPage, {
  catalogMetadata,
  type RegionParams,
} from '../../../../components/region-catalog-page';

export async function generateMetadata({ params }: RegionParams) {
  return catalogMetadata((await params).region, 'long_rent');
}
export default async function Page({ params }: RegionParams) {
  return (
    <RegionalCatalogPage slug={(await params).region} intent="long_rent" />
  );
}
