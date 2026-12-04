export type ListingFile = {
  id: string;
  kind: string;
  state: string;
  rotation?: number;
  variants?: Record<string, unknown>;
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
