export const effectiveMode =
  "CASE WHEN u.contact_mode='both' AND l.terms->>'contactMode' IN ('calls','messages') THEN l.terms->>'contactMode' ELSE u.contact_mode END";
export const selectedPhones = `FROM listing_contact_phones selection
  JOIN seller_contact_phones phone ON (phone.user_id,phone.id)=(selection.seller_id,selection.phone_id)
  WHERE selection.listing_id=l.id AND selection.seller_id=l.seller_id`;
