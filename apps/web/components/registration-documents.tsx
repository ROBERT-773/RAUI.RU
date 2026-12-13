import styles from './registration-documents.module.css';
import versions from '@raui/config/registration-documents.json';
import listingRules from '@raui/config/registration-listing-rules.json';
import processingConsent from '@raui/config/registration-processing-consent.json';
import { useEffect } from 'react';
import NewsletterConsent, {
  newsletterConsentVersion,
} from './newsletter-consent';

export function registrationAcceptance(form: FormData) {
  const checked = form.get('registrationDocuments') === 'on';
  return {
    ...versions,
    termsAccepted: checked,
    privacyAcknowledged: checked,
  };
}

const mandatoryDocuments = [
  {
    field: 'termsAccepted',
    lead: 'Я принимаю',
    title: 'Пользовательское соглашение',
    href: '/terms',
  },
  {
    field: 'privacyAcknowledged',
    lead: 'Я ознакомился с',
    title: 'политикой обработки персональных данных',
    href: '/privacy',
  },
  {
    field: 'listingRulesAccepted',
    lead: 'Я согласен с',
    title: 'правилами размещения объявлений',
    href: '/support/placement-rules',
  },
] as const;

export function signupDocumentsAccepted(form: FormData) {
  return mandatoryDocuments.every(({ field }) => form.get(field) === 'on');
}

export function signupRegistrationAcceptance(form: FormData) {
  return {
    ...versions,
    termsAccepted: form.get('termsAccepted') === 'on',
    privacyAcknowledged: form.get('privacyAcknowledged') === 'on',
    listingRulesAccepted: form.get('listingRulesAccepted') === 'on',
    listingRulesVersion: listingRules.version,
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
  onRequiredChange,
}: {
  disabled: boolean;
  autoFocus?: boolean;
  signup?: boolean;
  onRequiredChange?: (accepted: boolean) => void;
}) {
  useEffect(() => {
    if (signup && onRequiredChange) return () => onRequiredChange(false);
  }, [onRequiredChange, signup]);

  if (signup)
    return (
      <>
        <fieldset
          className={styles.mandatory}
          onChange={(event) => {
            const form = event.currentTarget.form;
            if (form)
              onRequiredChange?.(signupDocumentsAccepted(new FormData(form)));
          }}
        >
          <legend>Обязательные документы</legend>
          {mandatoryDocuments.map(({ field, lead, title, href }, index) => (
            <label className={`check-row ${styles.choice}`} key={field}>
              <input
                type="checkbox"
                required
                name={field}
                disabled={disabled}
                autoFocus={autoFocus && index === 0}
              />
              <span>
                {lead}{' '}
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {title}
                </a>
                {field === 'listingRulesAccepted' && (
                  <>
                    {' '}
                    и{' '}
                    <a href="/terms" target="_blank" rel="noopener noreferrer">
                      условиями оказания услуг
                    </a>
                  </>
                )}
                .
              </span>
            </label>
          ))}
        </fieldset>
        <details className={styles.optional}>
          <summary>Дополнительные согласия</summary>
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
        </details>
      </>
    );
  return (
    <label className={`check-row ${styles.choice}`}>
      <input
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
  );
}
