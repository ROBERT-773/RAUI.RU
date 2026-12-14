export function listingImageAlt(
  title: string | null | undefined,
  address: string | null | undefined,
  index: number,
  count: number,
  kind: 'photo' | 'floor_plan' = 'photo',
  scene?: string,
) {
  const name = title?.trim().replace(/\s+/g, ' ') ?? '';
  const location = address?.trim().replace(/\s+/g, ' ') ?? '';
  const subject = [name, location && !name.includes(location) ? location : '']
    .filter(Boolean)
    .join(', ');
  const label = scene
    ? scene + (count > 1 ? ', фото' : '')
    : kind === 'photo'
      ? 'Фото недвижимости'
      : 'Планировка объекта';
  const position = count > 1 ? ' ' + (index + 1) + ' из ' + count : '';
  return [label + position, subject].filter(Boolean).join(' — ');
}
