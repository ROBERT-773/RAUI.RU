import styles from './listing-required-mark.module.css';

export default function ListingRequiredMark() {
  return (
    <span data-required-mark className={styles.mark}>
      {' *'}
    </span>
  );
}
