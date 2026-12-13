export const analyticsUtcDay =
  "(transaction_timestamp() AT TIME ZONE 'UTC')::date";
export const analyticsRetentionDays = 90;

// Only call with a source-controlled SQL reference or bind placeholder.
export function listingMetrics(reference: 'l.id' | 'published.id' | '$1') {
  return `(SELECT jsonb_build_object(
    'views',count(*)
  ) FROM analytics_events WHERE listing_id=${reference} AND kind='view' AND day>=CURRENT_DATE-13)`;
}
