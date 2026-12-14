import { createRequire } from 'node:module';
import sharp from 'sharp';
import { unrelatedImageLabels } from './image-labels';

interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
interface HeifImage {
  is_primary(): boolean;
  get_width(): number;
  get_height(): number;
  display(image: Raster, callback: (result: Raster | null) => void): void;
  free(): void;
}
const lib = createRequire(__filename)('libheif-js/wasm-bundle') as {
  HeifDecoder: new () => {
    decode(bytes: Buffer): HeifImage[];
    decoder: unknown;
  };
  heif_context_free(handle: unknown): void;
};
const maxPixels = 40_000_000;
const maxBytes = 10 * 1024 * 1024;

function validSize(width: number, height: number) {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width > 0 &&
    height > 0 &&
    width * height <= maxPixels
  );
}

// libheif applies container rotation and mirroring. Only use EXIF on
// files without transform properties, or a portrait can be rotated twice.
function hasTransform(
  bytes: Buffer,
  start = 0,
  end = bytes.length,
  depth = 0,
): boolean {
  const path = ['meta', 'iprp', 'ipco'];
  for (let offset = start; offset + 8 <= end;) {
    const length = bytes.readUInt32BE(offset);
    const kind = bytes.toString('latin1', offset + 4, offset + 8);
    if (length < 8 || offset + length > end) break;
    if (depth === path.length && (kind === 'irot' || kind === 'imir'))
      return true;
    if (
      kind === path[depth] &&
      hasTransform(
        bytes,
        offset + (depth === 0 ? 12 : 8),
        offset + length,
        depth + 1,
      )
    )
      return true;
    offset += length;
  }
  return false;
}

async function convert(bytes: Buffer) {
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(bytes);
  const image = images[0];
  try {
    if (images.length !== 1 || !image?.is_primary()) throw Error();
    const width = image.get_width(),
      height = image.get_height();
    if (!validSize(width, height)) throw Error();
    // Metadata support varies by libvips build. HEVC pixels always come from WASM.
    const metadata = await sharp(bytes, { limitInputPixels: maxPixels })
      .metadata()
      .catch(() => undefined);
    if ((metadata?.pages ?? 1) > 1) throw Error();
    const raster = await new Promise<Raster>((resolve, reject) => {
      image.display(
        { width, height, data: new Uint8ClampedArray(width * height * 4) },
        (result) => (result ? resolve(result) : reject(Error())),
      );
    });
    const pipeline = sharp(
      Buffer.from(
        raster.data.buffer,
        raster.data.byteOffset,
        raster.data.byteLength,
      ),
      { raw: { width, height, channels: 4 }, limitInputPixels: maxPixels },
    );
    if (metadata?.orientation && !hasTransform(bytes)) {
      switch (metadata.orientation) {
        case 2:
          pipeline.flop();
          break;
        case 3:
          pipeline.rotate(180);
          break;
        case 4:
          pipeline.flip();
          break;
        case 5:
          pipeline.flip().rotate(90);
          break;
        case 6:
          pipeline.rotate(90);
          break;
        case 7:
          pipeline.flop().rotate(90);
          break;
        case 8:
          pipeline.rotate(270);
          break;
      }
    }
    const jpeg = await pipeline
      .flatten({ background: '#fff' })
      .resize({
        width: 4096,
        height: 4096,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 90 })
      .toBuffer();
    if (!jpeg.length || jpeg.length > maxBytes) throw Error();
    // Retain the moderation decision, never the source metadata or location.
    process.stdout.write(
      Buffer.from([metadata && unrelatedImageLabels(metadata, '') ? 1 : 0]),
    );
    process.stdout.write(jpeg);
  } finally {
    for (const entry of images) entry.free();
    lib.heif_context_free(decoder.decoder);
  }
}
async function run() {
  sharp.cache(false);
  sharp.concurrency(1);
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > maxBytes) throw Error();
    chunks.push(chunk);
  }
  await convert(Buffer.concat(chunks, length));
}
void run().catch(() => {
  process.exitCode = 1;
});
