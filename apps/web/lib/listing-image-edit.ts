export type ListingImageRotation = 0 | 90 | 180 | 270;

export type ListingImageCrop =
  | 'original'
  | 'square'
  | 'landscape'
  | 'portrait'
  // Coordinates use fractions of the already rotated image.
  | { x: number; y: number; width: number; height: number };

export type ListingImageAdjustments = {
  brightness: number;
  contrast: number;
  saturation: number;
};

export type ListingImageEdit = {
  rotation?: ListingImageRotation;
  crop?: ListingImageCrop;
  enhance?: boolean;
  adjustments?: Partial<ListingImageAdjustments>;
  watermark?: HTMLImageElement;
};

type Size = { width: number; height: number };
type Frame = Size & { x: number; y: number };
type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
type Decoded = Size & { source: CanvasImageSource; release: () => void };

const maxBytes = 10 * 1024 * 1024;
const maxSourcePixels = 40_000_000;
const maxSourceEdge = 16_384;
const outputEdge = 2560;
const extensions: Record<ImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const cropRatios = { square: 1, landscape: 4 / 3, portrait: 3 / 4 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function validateSize({ width, height }: Size) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > maxSourceEdge ||
    height > maxSourceEdge ||
    width * height > maxSourcePixels
  )
    throw new Error('Слишком большое или повреждённое изображение.');
}

function jpegSize(view: DataView): Size | undefined {
  let offset = 2;
  while (offset + 3 < view.byteLength && view.getUint8(offset++) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9 || offset + 2 > view.byteLength)
      break;
    if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) break;
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return length >= 8
        ? {
            width: view.getUint16(offset + 5),
            height: view.getUint16(offset + 3),
          }
        : undefined;
    offset += length;
  }
}

function webpSize(view: DataView): Size | undefined {
  const end = view.getUint32(4, true) + 8;
  if (end > view.byteLength || end < 20) return;
  for (let offset = 12; offset + 8 <= end;) {
    const tag = view.getUint32(offset);
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (length > end - start) return;
    if (tag === 0x56503858 && length >= 10) {
      const read24 = (at: number) =>
        view.getUint16(at, true) + view.getUint8(at + 2) * 65_536 + 1;
      return { width: read24(start + 4), height: read24(start + 7) };
    }
    if (tag === 0x5650384c && length >= 5 && view.getUint8(start) === 0x2f) {
      const bits = view.getUint32(start + 1, true);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    if (
      tag === 0x56503820 &&
      length >= 10 &&
      view.getUint16(start + 3) === 0x9d01 &&
      view.getUint8(start + 5) === 0x2a
    )
      return {
        width: view.getUint16(start + 6, true) & 0x3fff,
        height: view.getUint16(start + 8, true) & 0x3fff,
      };
    offset = start + length + (length % 2);
  }
}

export async function validateListingImage(file: File): Promise<ImageMime> {
  if (file.type && !(file.type in extensions))
    throw new Error('Поддерживаются только фотографии JPG, PNG и WebP.');
  if (file.size < 1 || file.size > maxBytes)
    throw new Error('Размер фотографии должен быть не больше 10 МБ.');
  const view = new DataView(await file.arrayBuffer());
  let mime: ImageMime | undefined;
  let dimensions: Size | undefined;
  if (
    view.byteLength >= 24 &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(8) === 13 &&
    view.getUint32(12) === 0x49484452
  ) {
    mime = 'image/png';
    dimensions = { width: view.getUint32(16), height: view.getUint32(20) };
  } else if (
    view.byteLength >= 12 &&
    view.getUint32(0) === 0x52494646 &&
    view.getUint32(8) === 0x57454250
  ) {
    mime = 'image/webp';
    dimensions = webpSize(view);
  } else if (view.byteLength >= 4 && view.getUint16(0) === 0xffd8) {
    mime = 'image/jpeg';
    dimensions = jpegSize(view);
  }
  if (!mime || !dimensions || (file.type && mime !== file.type))
    throw new Error('Не удалось прочитать фотографию. Проверьте формат файла.');
  validateSize(dimensions);
  return mime;
}

async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const source = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      return {
        source,
        width: source.width,
        height: source.height,
        release: () => source.close(),
      };
    } catch {
      // Some image codecs in WebKit are only available from an HTML image.
    }
  }
  const url = URL.createObjectURL(file);
  const source = new Image();
  try {
    if (typeof source.decode === 'function') {
      source.src = url;
      await source.decode();
    } else {
      await new Promise<void>((resolve, reject) => {
        source.onload = () => resolve();
        source.onerror = reject;
        source.src = url;
      });
    }
    return {
      source,
      width: source.naturalWidth,
      height: source.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Не удалось открыть фотографию. Выберите другой файл.');
  }
}

export function listingImageFrame(
  source: Size,
  rotation: ListingImageRotation = 0,
  crop: ListingImageCrop = 'original',
): Frame {
  const width =
    rotation === 90 || rotation === 270 ? source.height : source.width;
  const height =
    rotation === 90 || rotation === 270 ? source.width : source.height;
  if (crop === 'original') return { x: 0, y: 0, width, height };
  if (typeof crop === 'object') {
    if (
      ![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) ||
      crop.width <= 0 ||
      crop.height <= 0
    )
      throw new Error('Некорректная область кадрирования.');
    const x = clamp(Math.round(crop.x * width), 0, width - 1);
    const y = clamp(Math.round(crop.y * height), 0, height - 1);
    const right = clamp(
      Math.round((crop.x + crop.width) * width),
      x + 1,
      width,
    );
    const bottom = clamp(
      Math.round((crop.y + crop.height) * height),
      y + 1,
      height,
    );
    return { x, y, width: right - x, height: bottom - y };
  }
  const ratio = cropRatios[crop];
  const cropWidth = Math.max(1, Math.min(width, Math.round(height * ratio)));
  const cropHeight = Math.max(1, Math.min(height, Math.round(width / ratio)));
  return {
    x: Math.floor((width - cropWidth) / 2),
    y: Math.floor((height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  };
}

function drawPhoto(
  ctx: CanvasRenderingContext2D,
  image: Decoded,
  frame: Frame,
  rotation: ListingImageRotation,
) {
  const x = ctx.canvas.width / frame.width;
  const y = ctx.canvas.height / frame.height;
  if (!ctx.getContextAttributes?.().alpha) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(x, 0, 0, y, -frame.x * x, -frame.y * y);
  if (rotation === 90) ctx.translate(image.height, 0);
  else if (rotation === 180) ctx.translate(image.width, image.height);
  else if (rotation === 270) ctx.translate(0, image.width);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(image.source, 0, 0);
  ctx.resetTransform();
}

function luminance(red: number, green: number, blue: number) {
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function autoAdjust(data: Uint8ClampedArray): ListingImageAdjustments {
  const stride = 4 * Math.max(1, Math.ceil(data.length / 200_000));
  let pixels = 0;
  let sum = 0;
  let chroma = 0;
  const bins = new Uint32Array(256);
  for (let offset = 0; offset < data.length; offset += stride) {
    if (data[offset + 3]! < 32) continue;
    const [red, green, blue] = [
      data[offset]!,
      data[offset + 1]!,
      data[offset + 2]!,
    ];
    const light = luminance(red, green, blue);
    const bin = Math.round(light);
    bins[bin] = bins[bin]! + 1;
    sum += light;
    chroma += Math.max(red, green, blue) - Math.min(red, green, blue);
    pixels++;
  }
  if (!pixels) return { brightness: 0, contrast: 0, saturation: 0 };
  let lo = 0;
  let hi = 255;
  for (let dark = 0, light = 0; dark < pixels / 20 || light < pixels / 20;) {
    if (dark < pixels / 20) dark += bins[lo++]!;
    if (light < pixels / 20) light += bins[hi--]!;
  }
  return {
    brightness: clamp((128 - sum / pixels) * 0.17, -12, 14),
    contrast: clamp((180 - (hi - lo + 2)) * 0.08, -6, 12),
    saturation: clamp((66 - chroma / pixels) * 0.16, 0, 10),
  };
}

function adjustColors(
  ctx: CanvasRenderingContext2D,
  { enhance, adjustments }: ListingImageEdit,
) {
  if (!enhance && !Object.values(adjustments ?? {}).some(Boolean)) return;
  const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const { data } = pixels;
  const auto = enhance
    ? autoAdjust(data)
    : { brightness: 0, contrast: 0, saturation: 0 };
  function amount(
    key: keyof ListingImageAdjustments,
    lower: number,
    upper: number,
  ) {
    const manual = adjustments?.[key];
    return (
      clamp(auto[key] + (Number.isFinite(manual) ? manual! : 0), lower, upper) /
      100
    );
  }
  const brightness = amount('brightness', -40, 40) * 255;
  const contrast = 1 + amount('contrast', -50, 50);
  const saturation = 1 + amount('saturation', -100, 100);
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) continue;
    const red = data[offset]!;
    const green = data[offset + 1]!;
    const blue = data[offset + 2]!;
    const light = luminance(red, green, blue);
    const base = (light * (1 - saturation) - 128) * contrast + 128 + brightness;
    const gain = saturation * contrast;
    data[offset] = base + red * gain;
    data[offset + 1] = base + green * gain;
    data[offset + 2] = base + blue * gain;
  }
  ctx.putImageData(pixels, 0, 0);
}

function drawWatermark(ctx: CanvasRenderingContext2D, image: HTMLImageElement) {
  const { width, height } = ctx.canvas;
  const margin = Math.min(width, height) * 0.025;
  const scale = Math.min(
    (width * 0.23) / image.naturalWidth,
    (height * 0.12) / image.naturalHeight,
  );
  const markWidth = image.naturalWidth * scale;
  const markHeight = image.naturalHeight * scale;
  ctx.drawImage(
    image,
    width - margin - markWidth,
    height - margin - markHeight,
    markWidth,
    markHeight,
  );
}

function encode(canvas: HTMLCanvasElement, type: ImageMime) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, 0.92),
  );
}

function makeFile(blob: Blob | null, original: File) {
  if (!blob?.size || blob.size > maxBytes || !(blob.type in extensions)) return;
  const basename =
    original.name
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/]/g, '-')
      .slice(0, 190) || 'photo';
  return new File([blob], basename + '.' + extensions[blob.type as ImageMime], {
    type: blob.type,
    lastModified: original.lastModified,
  });
}

export async function renderListingImage(
  file: File,
  edit: ListingImageEdit = {},
  options: { maxEdge?: number; signal?: AbortSignal } = {},
): Promise<File> {
  options.signal?.throwIfAborted();
  const type = await validateListingImage(file);
  return renderImage(file, type, edit, options);
}

// The browser's native decoder handles HEIF orientation. Re-encoding via the
// canvas strips source metadata, including coordinates, before transmission.
export async function convertListingHeif(file: File): Promise<File> {
  if (!file.size || file.size > maxBytes)
    throw new Error('Размер фотографии должен быть не больше 10 МБ.');
  return renderImage(file, 'image/jpeg', {}, {});
}

async function renderImage(
  file: File,
  type: ImageMime,
  edit: ListingImageEdit,
  options: { maxEdge?: number; signal?: AbortSignal },
) {
  options.signal?.throwIfAborted();
  if (edit.watermark && !edit.watermark.naturalWidth) {
    try {
      await edit.watermark.decode();
    } catch {
      throw new Error('Не удалось открыть изображение водяного знака.');
    }
  }
  options.signal?.throwIfAborted();
  const image = await decode(file);
  const canvas = document.createElement('canvas');
  try {
    options.signal?.throwIfAborted();
    validateSize(image);
    const rotation = edit.rotation ?? 0;
    if (![0, 90, 180, 270].includes(rotation))
      throw new Error('Недопустимый угол поворота.');
    const frame = listingImageFrame(image, rotation, edit.crop);
    const edge = clamp(
      Number.isFinite(options.maxEdge) ? options.maxEdge! : outputEdge,
      1,
      outputEdge,
    );
    for (const fraction of [1, 0.75, 0.5]) {
      const scale = Math.min(
        1,
        (edge * fraction) / Math.max(frame.width, frame.height),
      );
      canvas.width = Math.max(1, Math.round(frame.width * scale));
      canvas.height = Math.max(1, Math.round(frame.height * scale));
      const context = canvas.getContext('2d', {
        alpha: type !== 'image/jpeg',
        colorSpace: 'srgb',
        willReadFrequently: !!edit.enhance || !!edit.adjustments,
      });
      if (!context) throw new Error('Браузер не смог подготовить фотографию.');
      drawPhoto(context, image, frame, rotation);
      adjustColors(context, edit);
      if (edit.watermark) drawWatermark(context, edit.watermark);
      try {
        const encoded =
          makeFile(await encode(canvas, type), file) ??
          (type === 'image/png'
            ? makeFile(await encode(canvas, 'image/webp'), file)
            : undefined);
        options.signal?.throwIfAborted();
        if (encoded) return encoded;
      } catch (failure) {
        if (options.signal?.aborted) throw failure;
        throw new Error(
          'Не удалось сохранить фотографию. Проверьте файл и источник водяного знака.',
          { cause: failure },
        );
      }
    }
    throw new Error('Не удалось сохранить фотографию размером до 10 МБ.');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    image.release();
  }
}
