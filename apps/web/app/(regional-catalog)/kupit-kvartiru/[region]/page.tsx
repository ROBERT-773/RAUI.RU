import RegionalCatalogPage, {
  catalogMetadata,
  type RegionParams,
} from '../../../../components/region-catalog-page';

export async function generateMetadata({ params }: RegionParams) {
  return catalogMetadata((await params).region, 'sale');
}
export default async function Page({ params }: RegionParams) {
  return <RegionalCatalogPage slug={(await params).region} intent="sale" />;
}
