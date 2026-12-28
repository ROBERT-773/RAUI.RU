export type PhotoScene =
  | 'facade'
  | 'entrance'
  | 'elevator'
  | 'window_view'
  | 'bathroom'
  | 'room'
  | 'hallway'
  | 'kitchen'
  | 'balcony'
  | 'surroundings';

export type ListingFile = {
  id: string;
  kind: string;
  state: string;
  rotation?: number;
  variants?: Record<string, unknown>;
  scene?: PhotoScene | null;
  sceneStatus?: 'pending' | 'done' | null;
};

export function hasReadyPreview(file: ListingFile) {
  return (
    file.state === 'ready' &&
    (file.variants === undefined || Boolean(file.variants.small))
  );
}

export function readyListingPhotos(files: ListingFile[]) {
  return files.filter((file) => file.kind === 'photo' && hasReadyPreview(file));
}

export function mediaReadyForModeration(media: ListingFile[]) {
  const count = readyListingPhotos(media).length;
  return (
    count >= 3 &&
    count <= 21 &&
    media.every(
      (file) =>
        (file.kind === 'photo' && file.state === 'failed') ||
        hasReadyPreview(file),
    )
  );
}
export function photoHint(count: number) {
  return count < 3
    ? `Для публикации нужно минимум 3 прошедших проверку фото. Прошло: ${count}. Не хватает: ${3 - count}.`
    : count < 5
      ? `Проверку прошли ${count} фото. Для публикации этого достаточно. Рекомендуем добавить ещё ${5 - count} фото.`
      : '';
}
