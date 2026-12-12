import { notFound } from 'next/navigation';
import RegionalCatalogPage, {
  catalogMetadata,
} from '../../../components/region-catalog-page';
import { moscowSearch } from '../../../lib/moscow-search';

type Props = { params: Promise<{ intent: string }> };
async function intentOf(params: Props['params']) {
  const { intent } = await params;
  if (!Object.hasOwn(moscowSearch, intent)) notFound();
  return moscowSearch[intent as keyof typeof moscowSearch].dealType;
}
export async function generateMetadata({ params }: Props) {
  return catalogMetadata('moskva', await intentOf(params));
}
export default async function Page({ params }: Props) {
  return <RegionalCatalogPage slug="moskva" intent={await intentOf(params)} />;
}
