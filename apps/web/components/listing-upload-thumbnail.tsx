import { useEffect, useRef } from 'react';
import styles from './listing-author-media.module.css';

export default function LocalThumbnail({ file }: { file: File | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tile = ref.current;
    if (!tile || !file || !URL.createObjectURL) return;
    const url = URL.createObjectURL(file);
    tile.style.backgroundImage = `url("${url}")`;
    return () => {
      tile.style.backgroundImage = '';
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return <span ref={ref} className={styles.preview} aria-hidden="true" />;
}
