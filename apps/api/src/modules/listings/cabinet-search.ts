export function cabinetSearchClause(
  queryParameter: '$2' | '$6',
  listingId: 'id' | 'l.id',
  searchableFields: readonly string[],
): string {
  // The field expressions are SQL fragments from the two cabinet queries.
  // Fold Cyrillic consistently on PostgreSQL installations with a C locale.
  const fold = (expression: string) =>
    `translate(lower(${expression}), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё', 'абвгдеежзийклмнопрстуфхцчшщъыьэюяе')`;
  return `(${queryParameter}::text IS NULL OR ${listingId}::text=lower(${queryParameter}) OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[${searchableFields.join(', ')}]::text[]) AS candidate(value)
    WHERE strpos(${fold('candidate.value')}, ${fold(queryParameter)})>0
  ))`;
}
