import Image from 'next/image';
import styles from './brand-logo.module.css';

export default function BrandLogo({
  showCaption = true,
}: {
  showCaption?: boolean;
}) {
  return (
    <span className={styles.brand}>
      <picture className={styles.wordmark}>
        <source
          media="(prefers-color-scheme: dark)"
          srcSet="/raui-logo-sapphire-dark.svg"
        />
        <Image
          src="/raui-logo-sapphire-light.svg"
          alt="РАУИ"
          width={194}
          height={80}
          unoptimized
        />
      </picture>
      {showCaption && (
        <span className={styles.caption}>Портал недвижимости</span>
      )}
    </span>
  );
}
