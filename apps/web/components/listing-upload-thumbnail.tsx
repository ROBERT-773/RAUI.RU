import { useEffect, useState } from 'react';
import { ImageIcon, ImageOff, FileImage } from 'lucide-react';
import { isHeif } from '../lib/listing-upload-files';
import styles from './listing-author-media.module.css';
import view from './listing-upload-thumbnail.module.css';

const frame = styles.preview + ' ' + view.frame;
const heicLabel = 'HEIC, превью после обработки';

export function HeicPlaceholder() {
  return (
    <span className={frame} role="img" aria-label={heicLabel} title={heicLabel}>
      <span className={view.placeholder} aria-hidden="true">
        <FileImage size={20} />
        <span className={view.caption}>{heicLabel}</span>
        <span className={view.short}>HEIC</span>
      </span>
    </span>
  );
}

// Read the actual signature. Phones can return JPEG bytes under a HEIC name
// or the reverse. Only create a URL for a supported raster, never for a HEIF.
async function previewType(file: File) {
  const head = new DataView(await file.slice(0, 12).arrayBuffer());
  if (
    head.byteLength >= 3 &&
    head.getUint16(0) === 0xffd8 &&
    head.getUint8(2) === 0xff
  )
    return 'image/jpeg';
  if (
    head.byteLength >= 8 &&
    head.getUint32(0) === 0x89504e47 &&
    head.getUint32(4) === 0x0d0a1a0a
  )
    return 'image/png';
  if (
    head.byteLength >= 12 &&
    head.getUint32(0) === 0x52494646 &&
    head.getUint32(8) === 0x57454250
  )
    return 'image/webp';
  if (await isHeif(file)) return 'heif';
}

type Preview =
  | { file: File; kind: 'heif' | 'broken' }
  | { file: File; kind: 'image'; url: string; ready: boolean };

export default function LocalThumbnail({ file }: { file: File | undefined }) {
  const [preview, setPreview] = useState<Preview>();
  useEffect(() => {
    if (!file) return;
    let active = true;
    let url: string | undefined;
    void previewType(file)
      .then((type) => {
        if (!active) return;
        if (type === 'heif') return setPreview({ file, kind: 'heif' });
        if (!type || !URL.createObjectURL)
          return setPreview({ file, kind: 'broken' });
        // The native decoder uses EXIF and the original pixel density, even
        // on high-DPI screens. A typed slice preserves the bytes and EXIF.
        url = URL.createObjectURL(
          file.type === type ? file : file.slice(0, file.size, type),
        );
        setPreview({ file, kind: 'image', url, ready: false });
      })
      .catch(() => {
        if (active) setPreview({ file, kind: 'broken' });
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  const current = preview?.file === file ? preview : undefined;
  if (current?.kind === 'heif') return <HeicPlaceholder />;
  const image = current?.kind === 'image' ? current : undefined;
  const broken = current?.kind === 'broken';
  return (
    <span className={frame} aria-hidden="true">
      {!image?.ready && (
        <span className={view.placeholder}>
          {broken ? <ImageOff size={20} /> : <ImageIcon size={20} />}
          {broken && <span className={view.caption}>Превью недоступно</span>}
        </span>
      )}
      {image && (
        <img
          key={image.url}
          src={image.url}
          alt=""
          className={view.photo}
          decoding="async"
          loading="lazy"
          draggable={false}
          data-ready={image.ready || undefined}
          onLoad={() =>
            setPreview((old) =>
              old === image ? { ...image, ready: true } : old,
            )
          }
          onError={() =>
            setPreview((old) =>
              old === image ? { file: image.file, kind: 'broken' } : old,
            )
          }
        />
      )}
    </span>
  );
}
