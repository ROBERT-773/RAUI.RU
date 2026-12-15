import sharp from 'sharp';

// These switches affect every sharp pipeline in this process. Apply them
// only in the standalone worker, never when importing the shared media code.
export function configureMediaWorkerImages() {
  sharp.cache(false);
  sharp.concurrency(1);
}
