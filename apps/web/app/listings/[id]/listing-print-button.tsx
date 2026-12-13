'use client';

import styles from './listing-summary.module.css';

export default function ListingPrintButton() {
  return (
    <button
      type="button"
      className={`${styles.action} ${styles.photoEdit}`}
      onClick={() => window.print()}
    >
      Печать
    </button>
  );
}
