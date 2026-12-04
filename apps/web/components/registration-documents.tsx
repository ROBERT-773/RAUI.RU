import styles from './registration-documents.module.css';
import versions from '@raui/config/registration-documents.json';
import type { ComponentProps } from 'react';

export function registrationAcceptance(form: FormData) {
  const checked = form.get('registrationDocuments') === 'on';
  return { ...versions, termsAccepted: checked, privacyAcknowledged: checked };
}
export default function RegistrationDocuments({
  disabled,
  autoFocus = false,
  inputProps,
}: {
  disabled: boolean;
  autoFocus?: boolean;
  inputProps?: Pick<
    ComponentProps<'input'>,
    'onBlur' | 'onInvalid' | 'onChange' | 'aria-invalid' | 'aria-describedby'
  >;
}) {
  return (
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
  );
}
