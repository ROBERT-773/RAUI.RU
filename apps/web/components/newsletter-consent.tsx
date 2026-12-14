import newsletterConsent from '@raui/config/newsletter-consent.json';
import type { ComponentProps } from 'react';
import styles from './registration-documents.module.css';

export const newsletterConsentVersion = newsletterConsent.version;

export default function NewsletterConsent({
  signup = false,
  checked,
  disabled,
  onChange,
}: Pick<ComponentProps<'input'>, 'checked' | 'disabled' | 'onChange'> & {
  signup?: boolean;
}) {
  return (
    <label className={`check-row ${styles.choice}`}>
      <input
        type="checkbox"
        name="newsletterConsent"
        autoComplete="off"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span>
        {signup
          ? 'Согласен получать от ООО «РАУИ» новости и рекламные предложения по электронной почте.'
          : newsletterConsent.text}{' '}
        <a href="/consent/newsletter" target="_blank" rel="noopener noreferrer">
          Текст согласия на рассылку
        </a>
      </span>
    </label>
  );
}
