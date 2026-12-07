import styles from './registration-documents.module.css';
import versions from '@raui/config/registration-documents.json';
import processingConsent from '@raui/config/registration-processing-consent.json';
import type { ComponentProps } from 'react';
import NewsletterConsent, {
  newsletterConsentVersion,
} from './newsletter-consent';

export function registrationAcceptance(form: FormData) {
  const checked = form.get('registrationDocuments') === 'on';
  return {
    ...versions,
    termsAccepted: checked,
    privacyAcknowledged: checked,
    ...(form.get('processingConsent') === 'on' && {
      processingConsentVersion: processingConsent.version,
    }),
    ...(form.get('newsletterConsent') === 'on' && { newsletterConsentVersion }),
  };
}
export default function RegistrationDocuments({
  disabled,
  autoFocus = false,
  signup = false,
  inputProps,
}: {
  disabled: boolean;
  autoFocus?: boolean;
  signup?: boolean;
  inputProps?: Pick<
    ComponentProps<'input'>,
    'onBlur' | 'onInvalid' | 'onChange' | 'aria-invalid' | 'aria-describedby'
  >;
}) {
  return (
    <>
      <label className={`check-row ${styles.choice}`}>
        <input
          {...inputProps}
          type="checkbox"
          autoFocus={autoFocus}
          required
          name="registrationDocuments"
          disabled={disabled}
        />
        <span>
          Принимаю{' '}
          <a href="/terms" target="_blank" rel="noopener noreferrer">
            Пользовательское соглашение
          </a>{' '}
          и подтверждаю ознакомление с{' '}
          <a href="/privacy" target="_blank" rel="noopener noreferrer">
            Политикой конфиденциальности
          </a>
          .
        </span>
      </label>
      {signup && (
        <>
          <label className={`check-row ${styles.choice}`}>
            <input
              type="checkbox"
              name="processingConsent"
              autoComplete="off"
              disabled={disabled}
            />
            <span>
              Даю{' '}
              <a
                href="/consent/registration"
                target="_blank"
                rel="noopener noreferrer"
              >
                согласие на обработку персональных данных при регистрации
              </a>
              . Это добровольно. Без согласия аккаунт тоже можно создать.
            </span>
          </label>
          <NewsletterConsent disabled={disabled} />
        </>
      )}
    </>
  );
}
