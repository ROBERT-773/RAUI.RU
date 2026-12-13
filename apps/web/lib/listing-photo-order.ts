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
