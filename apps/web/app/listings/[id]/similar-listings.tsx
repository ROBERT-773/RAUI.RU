import type { SearchDefinition } from '@raui/types/product';
import { Card } from '../../../components/card';
import { searchCatalog } from '../../../lib/server';
import styles from './listing-summary.module.css';

export default async function SimilarListings({
  id,
  filters,
}: {
  id: string;
  filters: SearchDefinition;
}) {
  const results = await searchCatalog({ ...filters, limit: 4 });
  const matches = results?.items.filter((item) => item.id !== id).slice(0, 3);
  if (!matches?.length) return null;
  return (
    <section className={styles.related} aria-labelledby="similar-listings">
      <h2 id="similar-listings">Похожие объявления</h2>
      <div className="cards">
        {matches.map((listing) => (
          <Card key={listing.id} listing={listing} />
        ))}
      </div>
    </section>
  );
}
